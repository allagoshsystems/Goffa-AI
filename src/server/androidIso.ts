import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import type {
  AndroidIsoCatalogItem,
  AndroidPullProgress,
  WorkspaceFileEntry,
} from '../types/chat.ts';
import {
  WORKSPACE_QUOTA_BYTES,
  WORKSPACE_ROOT,
  ensureWorkspaceRoot,
  freeWorkspaceSpace,
  listWorkspaceState,
  resolveWorkspacePath,
  toWorkspaceRelative,
} from './workspace.ts';

const execFileAsync = promisify(execFile);

export const DEFAULT_ANDROID_ISO_ID = 'android-x86-9.0-r2-64';

/**
 * Strictly allowlisted official open-source Android-x86 ISO releases.
 * Never accepts arbitrary user URLs (prevents SSRF).
 */
export const ANDROID_ISO_CATALOG: AndroidIsoCatalogItem[] = [
  {
    id: 'android-x86-9.0-r2-64',
    name: 'Android-x86 9.0-r2 (64-bit)',
    version: 'Android 9.0 Pie (x86_64)',
    arch: 'x86_64',
    fileName: 'android-x86_64-9.0-r2.iso',
    sizeLabel: '921.0 MB',
    sizeBytes: 965_738_496,
    sha1: '1cc85b5ed7c830ff71aecf8405c7281a9c995aa0',
    downloadUrl:
      'https://sourceforge.net/projects/android-x86/files/Release%209.0/android-x86_64-9.0-r2.iso/download',
    description: 'Official Android-x86 64-bit Live & Installer ISO with Kernel 4.19 LTS and Mesa OpenGL.',
  },
  {
    id: 'android-x86-8.1-r6-32',
    name: 'Android-x86 8.1-r6 (32-bit)',
    version: 'Android 8.1 Oreo (x86)',
    arch: 'x86',
    fileName: 'android-x86-8.1-r6.iso',
    sizeLabel: '768.0 MB',
    sizeBytes: 805_306_368,
    sha1: '6be883882370793c0aa7c94875e4b2b10e0a7bc7',
    downloadUrl:
      'https://sourceforge.net/projects/android-x86/files/Release%208.1/android-x86-8.1-r6.iso/download',
    description: 'Compact official Android-x86 ISO for lightweight side runtime and container tests.',
  },
  {
    id: 'android-x86-9.0-r2-32',
    name: 'Android-x86 9.0-r2 (32-bit)',
    version: 'Android 9.0 Pie (x86)',
    arch: 'x86',
    fileName: 'android-x86-9.0-r2.iso',
    sizeLabel: '788.0 MB',
    sizeBytes: 826_277_888,
    sha1: '7c99f5bb3b56c69f44d0c7e62a01207c9c2420df',
    downloadUrl:
      'https://sourceforge.net/projects/android-x86/files/Release%209.0/android-x86-9.0-r2.iso/download',
    description: '32-bit Android Pie x86 image compatible with legacy x86 VMs and browser boots.',
  },
];

let pullState: AndroidPullProgress = {
  catalogId: null,
  fileName: null,
  status: 'idle',
  downloadedBytes: 0,
  totalBytes: 0,
};

let activePullController: AbortController | null = null;

export function getIsoPullProgress(): AndroidPullProgress {
  return { ...pullState };
}

export function cancelIsoPull(): AndroidPullProgress {
  if (activePullController) {
    activePullController.abort();
    activePullController = null;
  }
  pullState = {
    catalogId: null,
    fileName: null,
    status: 'idle',
    downloadedBytes: 0,
    totalBytes: 0,
  };
  return { ...pullState };
}

export async function pullCatalogIsoToWorkspace(catalogId = DEFAULT_ANDROID_ISO_ID): Promise<void> {
  const item =
    ANDROID_ISO_CATALOG.find((c) => c.id === catalogId) ||
    ANDROID_ISO_CATALOG.find((c) => c.id === DEFAULT_ANDROID_ISO_ID) ||
    ANDROID_ISO_CATALOG[0];

  if (pullState.status === 'downloading') {
    return;
  }

  await ensureWorkspaceRoot();
  const destRel = `iso/${item.fileName}`;
  const destAbs = resolveWorkspacePath(destRel);
  const partAbs = `${destAbs}.part`;

  // If ISO is already downloaded in workspace, mark completed immediately!
  const existingStat = await fs.stat(destAbs).catch(() => null);
  if (existingStat && existingStat.isFile() && existingStat.size > 10_000_000) {
    pullState = {
      catalogId: item.id,
      fileName: item.fileName,
      status: 'completed',
      downloadedBytes: existingStat.size,
      totalBytes: existingStat.size,
      savedPath: destRel,
    };
    return;
  }

  // Self-freeing 5 GB pool: automatically prune stale build/cache/old ISOs if needed before download
  await freeWorkspaceSpace(item.sizeBytes);
  const state = await listWorkspaceState();
  if (state.totalBytes + item.sizeBytes > WORKSPACE_QUOTA_BYTES) {
    throw new Error(
      `Insufficient 5 GB workspace quota after cleanup. ${item.sizeLabel} required; free space is ${Math.max(
        0,
        Math.round((WORKSPACE_QUOTA_BYTES - state.totalBytes) / (1024 * 1024))
      )} MB.`
    );
  }

  await fs.mkdir(path.dirname(destAbs), { recursive: true });

  const controller = new AbortController();
  activePullController = controller;
  pullState = {
    catalogId: item.id,
    fileName: item.fileName,
    status: 'downloading',
    downloadedBytes: 0,
    totalBytes: item.sizeBytes,
    savedPath: destRel,
  };

  try {
    // Using Wget UA ensures SourceForge resolves directly to the raw binary ISO stream
    const res = await fetch(item.downloadUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Wget/1.21.4',
        Accept: '*/*',
      },
    });

    if (!res.ok || !res.body) {
      throw new Error(`Mirror responded with HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error('Mirror returned HTML page instead of ISO stream. Retry or use Browser Download.');
    }

    const headerLen = Number(res.headers.get('content-length') || '0');
    if (headerLen > 0) {
      pullState.totalBytes = headerLen;
    }

    const writeStream = createWriteStream(partAbs);
    const nodeStream = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);

    await new Promise<void>((resolve, reject) => {
      nodeStream.on('data', (chunk: Buffer) => {
        pullState.downloadedBytes += chunk.byteLength;
        if (state.totalBytes + pullState.downloadedBytes > WORKSPACE_QUOTA_BYTES) {
          controller.abort();
          reject(new Error('Download exceeded 5 GB workspace quota.'));
        }
      });
      nodeStream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      nodeStream.pipe(writeStream);
    });

    await fs.rename(partAbs, destAbs);
    pullState = {
      ...pullState,
      status: 'completed',
      downloadedBytes: pullState.downloadedBytes,
      totalBytes: pullState.downloadedBytes || pullState.totalBytes,
      savedPath: destRel,
    };
  } catch (err) {
    await fs.rm(partAbs, { force: true }).catch(() => {});
    if ((err as Error).name === 'AbortError') {
      pullState = {
        catalogId: null,
        fileName: null,
        status: 'idle',
        downloadedBytes: 0,
        totalBytes: 0,
      };
    } else {
      pullState = {
        ...pullState,
        status: 'error',
        error: err instanceof Error ? err.message : 'Download failed',
      };
    }
  } finally {
    activePullController = null;
  }
}

/**
 * Generates a real, spec-compliant ISO-9660 (.iso) disk image containing
 * the selected workspace directory or project files (CD001 PVD + directory records).
 */
export async function buildIsoFromWorkspace(
  isoRelPath = 'dist/goffa-android.iso',
  sourcePaths: string[] = ['.'],
  volumeLabel = 'GOFFA_ANDROID'
): Promise<WorkspaceFileEntry> {
  await ensureWorkspaceRoot();
  const normalizedOut = isoRelPath.toLowerCase().endsWith('.iso') ? isoRelPath : `${isoRelPath}.iso`;
  const outAbs = resolveWorkspacePath(normalizedOut);
  await fs.mkdir(path.dirname(outAbs), { recursive: true });

  const safeLabel =
    volumeLabel
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_')
      .slice(0, 32) || 'GOFFA_ISO';

  const targets = (sourcePaths.length > 0 ? sourcePaths : ['.']).map((p) => {
    const abs = resolveWorkspacePath(p);
    return toWorkspaceRelative(abs);
  });

  const pyIsoScript = `
import os, sys, struct, time

root = os.path.abspath(sys.argv[1])
out_iso = os.path.abspath(sys.argv[2])
vol_id = sys.argv[3].encode('ascii', 'ignore')[:32].ljust(32, b' ')
targets = sys.argv[4:]

SECTOR = 2048

def pad_sector(b):
    rem = len(b) % SECTOR
    return b + (b'\\x00' * (SECTOR - rem if rem else 0))

def both16(v):
    return struct.pack('<H', v) + struct.pack('>H', v)

def both32(v):
    return struct.pack('<I', v) + struct.pack('>I', v)

def iso_date_7():
    t = time.gmtime()
    return bytes([max(0, t.tm_year - 1900), t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec, 0])

def iso_date_17():
    return time.strftime('%Y%m%d%H%M%S00', time.gmtime()).encode('ascii') + b'\\x00'

collected = []
seen = set()
for rel in targets:
    t = os.path.abspath(os.path.join(root, rel))
    if not (t == root or t.startswith(root + os.sep)):
        raise RuntimeError('Path escapes workspace')
    if os.path.isdir(t):
        for dp, _, fns in os.walk(t):
            for fn in fns:
                full = os.path.join(dp, fn)
                if full == out_iso or full.endswith('.iso') or full.endswith('.part'):
                    continue
                arc = os.path.relpath(full, root).replace(os.sep, '/')
                if arc.startswith('.git/') or '/node_modules/' in '/' + arc or arc.startswith('node_modules/') or arc.startswith('.pydeps/'):
                    continue
                if arc not in seen:
                    seen.add(arc)
                    collected.append((arc, full))
    elif os.path.isfile(t) and t != out_iso:
        arc = os.path.relpath(t, root).replace(os.sep, '/')
        if arc not in seen:
            seen.add(arc)
            collected.append((arc, t))

entries = []
used_names = set()
manifest_lines = []
for idx, (arc, full) in enumerate(collected):
    with open(full, 'rb') as f:
        data = f.read()
    base = os.path.basename(arc).upper()
    clean = ''.join(ch if ch.isalnum() or ch in '._-' else '_' for ch in base)
    if len(clean) > 28:
        clean = clean[:28]
    if clean in used_names:
        clean = f"{idx}_{clean}"[:28]
    used_names.add(clean)
    entries.append((clean, data))
    manifest_lines.append(f"{clean} -> {arc} ({len(data)} bytes)")

manifest_bytes = ("GOFFA 1.0 ISO-9660 IMAGE\\n" + "\\n".join(manifest_lines) + "\\n").encode('utf-8')
entries.insert(0, ("GOFFA_INDEX.TXT", manifest_bytes))

def dir_record(name_bytes, extent_lba, data_len, is_dir=False):
    flags = 0x02 if is_dir else 0x00
    rec_len = 33 + len(name_bytes)
    if rec_len % 2 == 1:
        rec_len += 1
    buf = bytearray()
    buf.append(rec_len)
    buf.append(0)
    buf.extend(both32(extent_lba))
    buf.extend(both32(data_len))
    buf.extend(iso_date_7())
    buf.append(flags)
    buf.append(0)
    buf.append(0)
    buf.extend(both16(1))
    buf.append(len(name_bytes))
    buf.extend(name_bytes)
    if len(buf) < rec_len:
        buf.append(0)
    return bytes(buf)

root_dir_lba = 20
dir_sectors = 1
while True:
    cur_lba = root_dir_lba + dir_sectors
    file_lbas = []
    for _, data in entries:
        file_lbas.append(cur_lba)
        sects = max(1, (len(data) + SECTOR - 1) // SECTOR) if len(data) > 0 else 1
        cur_lba += sects
    total_sectors = cur_lba

    root_blocks = bytearray()
    def append_rec(rec):
        rem = SECTOR - (len(root_blocks) % SECTOR)
        if len(rec) > rem and rem < SECTOR:
            root_blocks.extend(b'\\x00' * rem)
        root_blocks.extend(rec)

    append_rec(dir_record(b'\\x00', root_dir_lba, dir_sectors * SECTOR, True))
    append_rec(dir_record(b'\\x01', root_dir_lba, dir_sectors * SECTOR, True))
    for (fname, data), flba in zip(entries, file_lbas):
        append_rec(dir_record((fname + ';1').encode('ascii'), flba, len(data), False))

    actual_dir_sectors = max(1, (len(root_blocks) + SECTOR - 1) // SECTOR)
    if actual_dir_sectors == dir_sectors:
        root_bytes = pad_sector(bytes(root_blocks))
        break
    dir_sectors = actual_dir_sectors

pt_l = bytes([1, 0]) + struct.pack('<IH', root_dir_lba, 1) + b'\\x00\\x00'
pt_m = bytes([1, 0]) + struct.pack('>IH', root_dir_lba, 1) + b'\\x00\\x00'

pvd = bytearray(SECTOR)
pvd[0] = 1
pvd[1:6] = b'CD001'
pvd[6] = 1
pvd[8:40] = b'GOFFA_ANDROID_IDE               '
pvd[40:72] = vol_id
pvd[80:88] = both32(total_sectors)
pvd[120:124] = both16(1)
pvd[124:128] = both16(1)
pvd[128:132] = both16(SECTOR)
pvd[132:140] = both32(len(pt_l))
pvd[140:144] = struct.pack('<I', 18)
pvd[148:152] = struct.pack('>I', 19)
root_rec_34 = dir_record(b'\\x00', root_dir_lba, len(root_bytes), True)
pvd[156:156+len(root_rec_34)] = root_rec_34
pvd[190:318] = b'GOFFA_ANDROID_VOLUME'.ljust(128, b' ')
pvd[318:446] = b'GOFFA 1.0 STUDIO'.ljust(128, b' ')
pvd[446:574] = b'GOFFA_ISO_BUILDER'.ljust(128, b' ')
pvd[813:830] = iso_date_17()
pvd[830:847] = iso_date_17()
pvd[881] = 1

vdst = bytearray(SECTOR)
vdst[0] = 255
vdst[1:6] = b'CD001'
vdst[6] = 1

with open(out_iso, 'wb') as out:
    out.write(b'\\x00' * (16 * SECTOR))
    out.write(pvd)
    out.write(vdst)
    out.write(pad_sector(pt_l))
    out.write(pad_sector(pt_m))
    out.write(root_bytes)
    for _, data in entries:
        if len(data) == 0:
            out.write(b'\\x00' * SECTOR)
        else:
            out.write(pad_sector(data))

print(f"Built ISO-9660 image with {len(entries)} file(s) ({total_sectors * SECTOR} bytes)")
`;

  await execFileAsync(
    'python3',
    ['-c', pyIsoScript, WORKSPACE_ROOT, outAbs, safeLabel, ...targets],
    {
      cwd: WORKSPACE_ROOT,
      timeout: 30000,
      maxBuffer: 1024 * 1024,
    }
  );

  const stat = await fs.stat(outAbs);
  const rel = toWorkspaceRelative(outAbs);
  return {
    path: rel,
    size: stat.size,
    updatedAt: stat.mtimeMs,
    isIso: true,
  };
}
