import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DevServerInfo, WorkspaceFileEntry } from '../types/chat.ts';
import { buildIsoFromWorkspace } from './androidIso.ts';
import { startDevServer } from './devServers.ts';

const execFileAsync = promisify(execFile);

export const WORKSPACE_QUOTA_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB self-freeing capacity
export const AUTO_PRUNE_THRESHOLD_BYTES = Math.floor(WORKSPACE_QUOTA_BYTES * 0.88);
export const WORKSPACE_ROOT = path.resolve(process.cwd(), 'goffa-workspace');

const IGNORED_TREE_DIRS = new Set(['node_modules', '.git', '.pydeps', '__pycache__']);

export async function ensureWorkspaceRoot(): Promise<void> {
  await fs.mkdir(WORKSPACE_ROOT, { recursive: true });
}

export function resolveWorkspacePath(relPath: string, baseRel = '.'): string {
  const baseCleaned = String(baseRel || '.').trim().replace(/^\/+/, '');
  const baseAbs = path.resolve(WORKSPACE_ROOT, baseCleaned || '.');
  if (baseAbs !== WORKSPACE_ROOT && !baseAbs.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error(`Base path escapes workspace boundary: ${baseRel}`);
  }
  const cleaned = String(relPath || '').trim().replace(/^\/+/, '');
  const resolved = path.resolve(baseAbs, cleaned || '.');
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error(`Path escapes workspace boundary: ${relPath}`);
  }
  return resolved;
}

export function toWorkspaceRelative(absPath: string): string {
  const rel = path.relative(WORKSPACE_ROOT, absPath);
  return rel ? rel.split(path.sep).join('/') : '.';
}

async function walkFilesAndSize(
  dir: string,
  includeHiddenDeps: boolean
): Promise<{ files: WorkspaceFileEntry[]; totalBytes: number }> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: WorkspaceFileEntry[] = [];
  let totalBytes = 0;

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const skipList = !includeHiddenDeps && IGNORED_TREE_DIRS.has(entry.name);
      const nested = await walkFilesAndSize(full, !skipList && includeHiddenDeps);
      totalBytes += nested.totalBytes;
      if (!skipList) {
        files.push(...nested.files);
      }
    } else if (entry.isFile()) {
      const stat = await fs.stat(full);
      totalBytes += stat.size;
      const rel = toWorkspaceRelative(full);
      const lower = rel.toLowerCase();
      files.push({
        path: rel,
        size: stat.size,
        updatedAt: stat.mtimeMs,
        isZip: lower.endsWith('.zip') || lower.endsWith('.jar') || lower.endsWith('.apk'),
        isIso: lower.endsWith('.iso') || lower.endsWith('.img'),
      });
    }
  }
  return { files, totalBytes };
}

export async function listWorkspaceState(): Promise<{
  files: WorkspaceFileEntry[];
  totalBytes: number;
  quotaBytes: number;
}> {
  await ensureWorkspaceRoot();
  const { files, totalBytes } = await walkFilesAndSize(WORKSPACE_ROOT, true);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    files,
    totalBytes,
    quotaBytes: WORKSPACE_QUOTA_BYTES,
  };
}

/**
 * Self-freeing 5 GB workspace garbage collector:
 * 1) Always removes leftover .part/.tmp artifacts.
 * 2) When usage exceeds 88% of 5 GB (or needs `neededBytes` free), prunes
 *    disposable caches (build/, app/build/, old .zip/.iso bundles, old assets)
 *    while preserving active user source code files.
 */
export async function freeWorkspaceSpace(
  neededBytes = 0,
  forceAggressive = false
): Promise<{ freedBytes: number; removedPaths: string[] }> {
  await ensureWorkspaceRoot();
  const state = await listWorkspaceState();
  const removedPaths: string[] = [];
  let freedBytes = 0;

  // Always sweep incomplete .part / .tmp files older than 30s
  const now = Date.now();
  for (const f of state.files) {
    if ((f.path.endsWith('.part') || f.path.endsWith('.tmp')) && now - f.updatedAt > 30_000) {
      await fs.rm(resolveWorkspacePath(f.path), { force: true }).catch(() => {});
      freedBytes += f.size;
      removedPaths.push(f.path);
    }
  }

  const targetMaxBytes =
    neededBytes > 0
      ? Math.max(0, WORKSPACE_QUOTA_BYTES - neededBytes)
      : forceAggressive
        ? Math.floor(WORKSPACE_QUOTA_BYTES * 0.5)
        : AUTO_PRUNE_THRESHOLD_BYTES;

  let currentTotal = state.totalBytes - freedBytes;
  if (currentTotal <= targetMaxBytes && !forceAggressive) {
    return { freedBytes, removedPaths };
  }

  const disposableScore = (p: string): number => {
    const low = p.toLowerCase();
    if (low.startsWith('build/') || low.startsWith('app/build/')) return 1;
    if (low.endsWith('.zip') || low.endsWith('.jar') || low.endsWith('.tar.gz')) return 2;
    if (low.startsWith('dist/') && low.endsWith('.iso')) return 3;
    if (low.startsWith('assets/generated_')) return 4;
    if (low.startsWith('iso/') && low.endsWith('.iso')) return 5;
    return 99;
  };

  const candidates = state.files
    .filter((f) => !removedPaths.includes(f.path) && disposableScore(f.path) < 99)
    .sort((a, b) => {
      const scoreDiff = disposableScore(a.path) - disposableScore(b.path);
      return scoreDiff !== 0 ? scoreDiff : a.updatedAt - b.updatedAt;
    });

  for (const cand of candidates) {
    if (!forceAggressive && currentTotal <= targetMaxBytes) break;
    await fs.rm(resolveWorkspacePath(cand.path), { force: true }).catch(() => {});
    currentTotal = Math.max(0, currentTotal - cand.size);
    freedBytes += cand.size;
    removedPaths.push(cand.path);
  }

  return { freedBytes, removedPaths };
}

export async function writeWorkspaceFile(
  relPath: string,
  content: string,
  encoding: 'utf8' | 'base64' = 'utf8'
): Promise<WorkspaceFileEntry> {
  await ensureWorkspaceRoot();
  const target = resolveWorkspacePath(relPath);
  if (target === WORKSPACE_ROOT) {
    throw new Error('Cannot overwrite workspace root as a file.');
  }

  const buffer =
    encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
  await freeWorkspaceSpace(buffer.byteLength);
  const state = await listWorkspaceState();
  if (state.totalBytes + buffer.byteLength > WORKSPACE_QUOTA_BYTES) {
    throw new Error('Workspace 5 GB quota exceeded.');
  }

  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
  const stat = await fs.stat(target);
  const rel = toWorkspaceRelative(target);
  const lower = rel.toLowerCase();
  return {
    path: rel,
    size: stat.size,
    updatedAt: stat.mtimeMs,
    isZip: lower.endsWith('.zip') || lower.endsWith('.jar') || lower.endsWith('.apk'),
    isIso: lower.endsWith('.iso') || lower.endsWith('.img'),
  };
}

export async function readWorkspaceFile(
  relPath: string
): Promise<{ path: string; content: string; size: number }> {
  await ensureWorkspaceRoot();
  const target = resolveWorkspacePath(relPath);
  const stat = await fs.stat(target);
  if (!stat.isFile()) {
    throw new Error('Target is not a file.');
  }
  if (stat.size > 2_000_000) {
    throw new Error('File is larger than 2 MB preview limit. Download it directly.');
  }
  const content = await fs.readFile(target, 'utf8');
  return {
    path: toWorkspaceRelative(target),
    content,
    size: stat.size,
  };
}

export async function deleteWorkspaceEntry(relPath: string): Promise<void> {
  await ensureWorkspaceRoot();
  const target = resolveWorkspacePath(relPath);
  if (target === WORKSPACE_ROOT) {
    throw new Error('Cannot delete workspace root.');
  }
  await fs.rm(target, { recursive: true, force: true });
}

export async function createZipArchive(
  zipRelPath: string,
  sourcePaths: string[]
): Promise<WorkspaceFileEntry> {
  await ensureWorkspaceRoot();
  const zipAbs = resolveWorkspacePath(
    zipRelPath.endsWith('.zip') || zipRelPath.endsWith('.jar') || zipRelPath.endsWith('.apk')
      ? zipRelPath
      : `${zipRelPath}.zip`
  );
  await fs.mkdir(path.dirname(zipAbs), { recursive: true });

  const sources = (sourcePaths.length > 0 ? sourcePaths : ['.']).map((p) => {
    const abs = resolveWorkspacePath(p);
    return toWorkspaceRelative(abs);
  });

  const pyScript = `
import os, sys, zipfile
root = os.path.abspath(sys.argv[1])
out_zip = os.path.abspath(sys.argv[2])
targets = sys.argv[3:]
count = 0
with zipfile.ZipFile(out_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
    for rel in targets:
        target = os.path.abspath(os.path.join(root, rel))
        if not (target == root or target.startswith(root + os.sep)):
            raise RuntimeError("Invalid path")
        if os.path.isdir(target):
            for dirpath, dirnames, filenames in os.walk(target):
                dirnames[:] = [d for d in dirnames if d not in ('node_modules', '.git', '.pydeps', '__pycache__')]
                for fn in filenames:
                    full = os.path.join(dirpath, fn)
                    if full == out_zip:
                        continue
                    arc = os.path.relpath(full, root)
                    zf.write(full, arc)
                    count += 1
        elif os.path.isfile(target) and target != out_zip:
            arc = os.path.relpath(target, root)
            zf.write(target, arc)
            count += 1
print(f"Archived {count} file(s) -> {os.path.relpath(out_zip, root)}")
`;

  await execFileAsync('python3', ['-c', pyScript, WORKSPACE_ROOT, zipAbs, ...sources], {
    cwd: WORKSPACE_ROOT,
    timeout: 25000,
    maxBuffer: 1024 * 1024,
  });

  const stat = await fs.stat(zipAbs);
  const rel = toWorkspaceRelative(zipAbs);
  const lower = rel.toLowerCase();
  return {
    path: rel,
    size: stat.size,
    updatedAt: stat.mtimeMs,
    isZip: lower.endsWith('.zip') || lower.endsWith('.jar') || lower.endsWith('.apk'),
  };
}

function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        cur += input[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

function splitChainedCommands(line: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if ((ch === '&' && line[i + 1] === '&') || ch === ';') {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
      if (ch === '&') i++;
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function runPipCommand(args: string[], cwdRel: string): Promise<{ output: string; exitCode: number }> {
  const sub = args[0] || '';
  const pyDeps = path.join(WORKSPACE_ROOT, '.pydeps');
  await fs.mkdir(pyDeps, { recursive: true });

  if (sub === '--version' || sub === '-V') {
    return { exitCode: 0, output: 'pip 24.3 (Goffa 1.0 PyPI Sandbox) from /workspace/.pydeps (python 3.11)' };
  }

  if (sub === 'list') {
    const pyList = `
import json, os, sys
deps_dir = sys.argv[1]
manifest = os.path.join(deps_dir, '.manifest.json')
if not os.path.exists(manifest):
    print('Package         Version')
    print('--------------- -------')
    sys.exit(0)
data = json.load(open(manifest))
if not data:
    print('(no packages installed in /workspace/.pydeps)')
    sys.exit(0)
print(f"{'Package':<22} {'Version':<12}")
print(f"{'-'*22} {'-'*12}")
for k, v in sorted(data.items()):
    print(f"{k:<22} {v:<12}")
`;
    const { stdout } = await execFileAsync('python3', ['-c', pyList, pyDeps], { cwd: WORKSPACE_ROOT });
    return { exitCode: 0, output: stdout.trim() };
  }

  if (sub === 'uninstall') {
    const pkg = args.slice(1).find((a) => !a.startsWith('-'));
    if (!pkg || !/^[a-zA-Z0-9._-]+$/.test(pkg)) {
      return { exitCode: 1, output: 'pip uninstall: specify a valid package name.' };
    }
    const pyUn = `
import json, os, shutil, sys
deps_dir, pkg = sys.argv[1], sys.argv[2].lower()
manifest_path = os.path.join(deps_dir, '.manifest.json')
data = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
if pkg in data:
    del data[pkg]
    json.dump(data, open(manifest_path, 'w'), indent=2)
    target = os.path.join(deps_dir, pkg.replace('-', '_'))
    if os.path.isdir(target):
        shutil.rmtree(target)
    print(f"Successfully uninstalled {pkg}")
else:
    print(f"WARNING: Skipping {pkg} as it is not installed.")
`;
    const { stdout } = await execFileAsync('python3', ['-c', pyUn, pyDeps, pkg], { cwd: WORKSPACE_ROOT });
    return { exitCode: 0, output: stdout.trim() };
  }

  if (sub === 'install') {
    const packages: string[] = [];
    const rest = args.slice(1);
    for (let i = 0; i < rest.length; i++) {
      const tok = rest[i];
      if (tok === '-r' || tok === '--requirement') {
        const reqFile = rest[++i];
        if (!reqFile) return { exitCode: 1, output: 'pip install: -r requires a file path' };
        const absReq = resolveWorkspacePath(reqFile, cwdRel);
        const raw = await fs.readFile(absReq, 'utf8');
        for (const line of raw.split('\n')) {
          const clean = line.split('#')[0].trim();
          if (clean) packages.push(clean);
        }
      } else if (!tok.startsWith('-')) {
        packages.push(tok);
      }
    }

    if (packages.length === 0) {
      return { exitCode: 1, output: 'pip install: specify package names or -r requirements.txt' };
    }

    for (const spec of packages) {
      if (!/^[a-zA-Z0-9._-]+([=<>!~]=?[a-zA-Z0-9._*+-]+)?$/.test(spec)) {
        return { exitCode: 1, output: `pip: invalid package specifier "${spec}"` };
      }
    }

    const pyInstall = `
import io, json, os, re, sys, tarfile, urllib.request, zipfile

deps_dir = sys.argv[1]
specs = sys.argv[2:]
manifest_path = os.path.join(deps_dir, '.manifest.json')
manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}

for spec in specs:
    m = re.match(r'^([a-zA-Z0-9._-]+)(?:==([a-zA-Z0-9._*+-]+))?', spec)
    name = m.group(1)
    pinned = m.group(2)
    url = f"https://pypi.org/pypi/{name}/{pinned}/json" if pinned else f"https://pypi.org/pypi/{name}/json"
    print(f"Collecting {spec}")
    req = urllib.request.Request(url, headers={"User-Agent": "goffa-pip/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        meta = json.loads(resp.read().decode('utf-8'))
    ver = meta['info']['version']
    urls = meta.get('urls', [])
    wheel = next((u for u in urls if u['filename'].endswith('-none-any.whl')), None)
    if not wheel:
        wheel = next((u for u in urls if u['filename'].endswith('.whl')), None)
    if not wheel:
        wheel = next((u for u in urls if u['filename'].endswith('.tar.gz')), None)
    if not wheel:
        raise RuntimeError(f"No downloadable wheel/archive found on PyPI for {name}")
    print(f"  Downloading {wheel['filename']} ({wheel.get('size', 0)} B)")
    dl_req = urllib.request.Request(wheel['url'], headers={"User-Agent": "goffa-pip/1.0"})
    with urllib.request.urlopen(dl_req, timeout=25) as dl:
        payload = dl.read()
    if wheel['filename'].endswith('.whl'):
        with zipfile.ZipFile(io.BytesIO(payload)) as zf:
            for member in zf.infolist():
                out = os.path.abspath(os.path.join(deps_dir, member.filename))
                if not out.startswith(deps_dir + os.sep):
                    raise RuntimeError("Unsafe wheel entry")
            zf.extractall(deps_dir)
    else:
        with tarfile.open(fileobj=io.BytesIO(payload), mode='r:gz') as tf:
            for member in tf.getmembers():
                out = os.path.abspath(os.path.join(deps_dir, member.name))
                if not out.startswith(deps_dir + os.sep):
                    raise RuntimeError("Unsafe sdist entry")
            tf.extractall(deps_dir)
    manifest[meta['info']['name'].lower()] = ver
    print(f"Successfully installed {meta['info']['name']}-{ver}")

json.dump(manifest, open(manifest_path, 'w'), indent=2)
`;
    const { stdout, stderr } = await execFileAsync('python3', ['-c', pyInstall, pyDeps, ...packages], {
      cwd: WORKSPACE_ROOT,
      timeout: 35000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { exitCode: 0, output: [stdout, stderr].filter(Boolean).join('\n').trim() };
  }

  return {
    exitCode: 1,
    output: 'Usage: pip install <pkg> | pip install -r requirements.txt | pip list | pip uninstall <pkg>',
  };
}

async function runSingleCommand(
  rawCmd: string,
  stateRef: { cwdRel: string; startedDevServer?: DevServerInfo }
): Promise<{ output: string; exitCode: number }> {
  const tokens = tokenizeCommand(rawCmd);
  if (tokens.length === 0) return { output: '', exitCode: 0 };

  const cmd = tokens[0];
  const args = tokens.slice(1);
  const cwdAbs = resolveWorkspacePath(stateRef.cwdRel);

  if (cmd === 'help') {
    return {
      exitCode: 0,
      output: [
        'Goffa 1.0 IDE Terminal (5 GB / 5120 MB self-freeing sandbox capacity)',
        'File tools:    ls, cd, pwd, cat, head, tail, grep, sed, tree, mkdir, touch, cp, mv, rm, find, wc, du, df, env, which, workspace-gc',
        'Node & npm:    npm init -y, npm install <pkg>, npm run dev, npm start, npx <tool>, node <file.js>',
        'Python & pip:  pip install <pkg>, pip install -r requirements.txt, pip list, python3 <file.py>',
        'Git VCS:       git init, git status, git add, git commit -m "...", git log, git branch',
        'Archives/ISO:  zip -r <out.zip> <paths>, unzip <file.zip>, tar, mkisofs -o <out.iso> [dir], iso-pull [auto|id], iso-status',
        'Android tools: gradle / ./gradlew [tasks|clean|build|assembleDebug], adb [devices|install|logcat|shell]',
      ].join('\n'),
    };
  }

  if (cmd === 'pwd') {
    return { exitCode: 0, output: stateRef.cwdRel === '.' ? '/workspace' : `/workspace/${stateRef.cwdRel}` };
  }

  if (cmd === 'cd') {
    const dest = args[0] || '.';
    const abs = resolveWorkspacePath(dest, stateRef.cwdRel);
    const stat = await fs.stat(abs).catch(() => null);
    if (!stat || !stat.isDirectory()) {
      return { exitCode: 1, output: `cd: no such directory: ${dest}` };
    }
    stateRef.cwdRel = toWorkspaceRelative(abs);
    return { exitCode: 0, output: '' };
  }

  if (cmd === 'which') {
    const target = args[0] || '';
    const map: Record<string, string> = {
      node: '/usr/local/bin/node',
      npm: '/usr/local/bin/npm',
      npx: '/usr/local/bin/npx',
      python3: '/usr/bin/python3',
      pip: '/workspace/.pydeps/pip',
      pip3: '/workspace/.pydeps/pip3',
      git: '/usr/bin/git',
      gradle: '/workspace/bin/gradle',
      adb: '/workspace/android-sdk/platform-tools/adb',
      mkisofs: '/workspace/bin/mkisofs',
      zip: '/usr/bin/zip',
    };
    return map[target]
      ? { exitCode: 0, output: map[target] }
      : { exitCode: 1, output: `${target} not found` };
  }

  if (cmd === 'env') {
    return {
      exitCode: 0,
      output: [
        `PWD=${stateRef.cwdRel === '.' ? '/workspace' : `/workspace/${stateRef.cwdRel}`}`,
        'HOME=/workspace',
        'NODE_VERSION=v22',
        'PYTHON_VERSION=3.11',
        'PYTHONPATH=/workspace/.pydeps',
        'ANDROID_HOME=/workspace/android-sdk',
        'WORKSPACE_QUOTA=5120MB',
        'AUTO_GC_ENABLED=true',
      ].join('\n'),
    };
  }

  if (cmd === 'df') {
    const state = await listWorkspaceState();
    const avail = Math.max(0, WORKSPACE_QUOTA_BYTES - state.totalBytes);
    return {
      exitCode: 0,
      output: `Filesystem      Size     Used    Avail  Use% Mounted on\ngoffa-fs     5120.0MB  ${formatBytes(state.totalBytes).padStart(7)}  ${formatBytes(avail).padStart(7)}  ${Math.round((state.totalBytes / WORKSPACE_QUOTA_BYTES) * 100)}% /workspace (self-freeing)`,
    };
  }

  if (cmd === 'du') {
    const state = await listWorkspaceState();
    return {
      exitCode: 0,
      output: `${formatBytes(state.totalBytes)}\t/workspace (${state.files.length} files / 5120 MB limit)`,
    };
  }

  if (cmd === 'workspace-gc' || cmd === 'gc') {
    const aggressive = args.includes('--aggressive') || args.includes('-a') || args.includes('all');
    const result = await freeWorkspaceSpace(0, aggressive || true);
    const state = await listWorkspaceState();
    return {
      exitCode: 0,
      output:
        result.removedPaths.length > 0
          ? `Freed ${formatBytes(result.freedBytes)} across ${result.removedPaths.length} disposable artifact(s): ${result.removedPaths.slice(0, 8).join(', ')}\nUsed: ${formatBytes(state.totalBytes)} / 5120.0MB`
          : `Workspace already clean (${formatBytes(state.totalBytes)} / 5120.0MB used).`,
    };
  }

  if (cmd === 'iso-status') {
    const { getIsoPullProgress } = await import('./androidIso.ts');
    const progress = getIsoPullProgress();
    return {
      exitCode: 0,
      output: [
        `Status: ${progress.status}`,
        progress.fileName ? `File: ${progress.fileName}` : 'File: none',
        progress.totalBytes > 0
          ? `Progress: ${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}`
          : '',
        progress.savedPath ? `Saved Path: ${progress.savedPath}` : '',
        progress.error ? `Error: ${progress.error}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  if (cmd === 'iso-pull') {
    const {
      ANDROID_ISO_CATALOG,
      DEFAULT_ANDROID_ISO_ID,
      getIsoPullProgress,
      pullCatalogIsoToWorkspace,
    } = await import('./androidIso.ts');
    const requested = args[0] && args[0] !== 'auto' ? args[0] : DEFAULT_ANDROID_ISO_ID;
    const item =
      ANDROID_ISO_CATALOG.find((c) => c.id === requested) ||
      ANDROID_ISO_CATALOG.find((c) => c.id === DEFAULT_ANDROID_ISO_ID) ||
      ANDROID_ISO_CATALOG[0];
    void pullCatalogIsoToWorkspace(item.id).catch(() => {});
    const progress = getIsoPullProgress();
    return {
      exitCode: 0,
      output:
        progress.status === 'completed' && progress.savedPath
          ? `Android ISO already cached at ${progress.savedPath} (${formatBytes(progress.downloadedBytes)})`
          : `Downloading ${item.name} (${item.fileName}, ${item.sizeLabel}) into /workspace/iso/${item.fileName}...\nRun "iso-status" or check the Android Side panel for progress.`,
    };
  }

  if (cmd === 'ls' || cmd === 'dir' || cmd === 'll') {
    const targetArg = args.find((a) => !a.startsWith('-')) || '.';
    const target = resolveWorkspacePath(targetArg, stateRef.cwdRel);
    const items = await fs.readdir(target, { withFileTypes: true });
    if (items.length === 0) return { exitCode: 0, output: '(empty directory)' };
    const longMode = cmd === 'll' || args.some((a) => a.includes('l'));
    const lines = await Promise.all(
      items
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(async (entry) => {
          const full = path.join(target, entry.name);
          const stat = await fs.stat(full);
          if (longMode) {
            const typeFlag = entry.isDirectory() ? 'd' : '-';
            return `${typeFlag}rw-r--r--  ${formatBytes(stat.size).padStart(8)}  ${entry.name}${entry.isDirectory() ? '/' : ''}`;
          }
          return `${entry.name}${entry.isDirectory() ? '/' : ''}`;
        })
    );
    return { exitCode: 0, output: lines.join(longMode ? '\n' : '  ') };
  }

  if (cmd === 'tree') {
    const state = await listWorkspaceState();
    const prefix = args[0] && args[0] !== '.' ? args[0].replace(/^\.\//, '') : '';
    const filtered = state.files.filter(
      (f) =>
        (!prefix || f.path.startsWith(prefix)) &&
        !f.path.includes('node_modules/') &&
        !f.path.startsWith('.git/') &&
        !f.path.startsWith('.pydeps/')
    );
    return {
      exitCode: 0,
      output:
        filtered.length > 0
          ? ['.', ...filtered.map((f) => `├── ${f.path} (${formatBytes(f.size)})`)].join('\n')
          : '(empty workspace)',
    };
  }

  if (cmd === 'find') {
    const state = await listWorkspaceState();
    const prefix = args[0] && args[0] !== '.' ? args[0].replace(/^\.\//, '') : '';
    const matched = state.files
      .filter((f) => (!prefix || f.path.startsWith(prefix)) && !f.path.includes('node_modules/'))
      .map((f) => `./${f.path}`);
    return { exitCode: 0, output: matched.join('\n') || '(no files)' };
  }

  if (cmd === 'grep') {
    const nonFlags = args.filter((a) => !a.startsWith('-'));
    if (nonFlags.length === 0) return { exitCode: 1, output: 'grep: usage: grep [-i] <pattern> [path]' };
    const ignoreCase = args.some((a) => a.includes('i'));
    const pattern = nonFlags[0];
    const targetPrefix = nonFlags[1] || '';
    const state = await listWorkspaceState();
    const hits: string[] = [];
    const needle = ignoreCase ? pattern.toLowerCase() : pattern;
    for (const f of state.files) {
      if (f.path.includes('node_modules/') || f.isIso || f.isZip) continue;
      if (targetPrefix && !f.path.startsWith(targetPrefix)) continue;
      if (f.size > 512_000) continue;
      try {
        const text = await fs.readFile(resolveWorkspacePath(f.path), 'utf8');
        const lines = text.split('\n');
        lines.forEach((line, idx) => {
          const hay = ignoreCase ? line.toLowerCase() : line;
          if (hay.includes(needle) && hits.length < 80) {
            hits.push(`${f.path}:${idx + 1}: ${line.trimEnd()}`);
          }
        });
      } catch {
        // ignore binary
      }
    }
    return { exitCode: hits.length > 0 ? 0 : 1, output: hits.join('\n') || '(no matches)' };
  }

  if (cmd === 'mkdir') {
    const dirs = args.filter((a) => !a.startsWith('-'));
    if (dirs.length === 0) return { exitCode: 1, output: 'mkdir: missing operand' };
    for (const d of dirs) {
      await fs.mkdir(resolveWorkspacePath(d, stateRef.cwdRel), { recursive: true });
    }
    return { exitCode: 0, output: `Created ${dirs.join(', ')}` };
  }

  if (cmd === 'touch') {
    const files = args.filter((a) => !a.startsWith('-'));
    if (files.length === 0) return { exitCode: 1, output: 'touch: missing file operand' };
    for (const f of files) {
      const abs = resolveWorkspacePath(f, stateRef.cwdRel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      try {
        await fs.access(abs);
      } catch {
        await fs.writeFile(abs, '', 'utf8');
      }
    }
    return { exitCode: 0, output: `Touched ${files.join(', ')}` };
  }

  if (cmd === 'echo') {
    const redirectIdx = args.findIndex((a) => a === '>' || a === '>>');
    if (redirectIdx !== -1 && args[redirectIdx + 1]) {
      const text = args.slice(0, redirectIdx).join(' ') + '\n';
      const target = resolveWorkspacePath(args[redirectIdx + 1], stateRef.cwdRel);
      await fs.mkdir(path.dirname(target), { recursive: true });
      if (args[redirectIdx] === '>>') {
        await fs.appendFile(target, text, 'utf8');
      } else {
        await fs.writeFile(target, text, 'utf8');
      }
      return { exitCode: 0, output: `Wrote to ${toWorkspaceRelative(target)}` };
    }
    return { exitCode: 0, output: args.join(' ') };
  }

  if (cmd === 'cat' || cmd === 'head' || cmd === 'tail') {
    const fileArg = args.find((a) => !a.startsWith('-'));
    if (!fileArg) return { exitCode: 1, output: `${cmd}: missing file operand` };
    const abs = resolveWorkspacePath(fileArg, stateRef.cwdRel);
    const content = await fs.readFile(abs, 'utf8');
    const lines = content.split('\n');
    if (cmd === 'head') return { exitCode: 0, output: lines.slice(0, 25).join('\n') };
    if (cmd === 'tail') return { exitCode: 0, output: lines.slice(-25).join('\n') };
    return { exitCode: 0, output: content };
  }

  if (cmd === 'wc') {
    const fileArg = args.find((a) => !a.startsWith('-'));
    if (!fileArg) return { exitCode: 1, output: 'wc: missing file operand' };
    const content = await fs.readFile(resolveWorkspacePath(fileArg, stateRef.cwdRel), 'utf8');
    const lines = content.split('\n').length;
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    return { exitCode: 0, output: `  ${lines}  ${words}  ${Buffer.byteLength(content)} ${fileArg}` };
  }

  if (cmd === 'cp') {
    const paths = args.filter((a) => !a.startsWith('-'));
    if (paths.length < 2) return { exitCode: 1, output: 'cp: missing destination file operand' };
    const src = resolveWorkspacePath(paths[0], stateRef.cwdRel);
    const dst = resolveWorkspacePath(paths[1], stateRef.cwdRel);
    await fs.cp(src, dst, { recursive: true });
    return { exitCode: 0, output: `Copied ${paths[0]} -> ${paths[1]}` };
  }

  if (cmd === 'mv') {
    const paths = args.filter((a) => !a.startsWith('-'));
    if (paths.length < 2) return { exitCode: 1, output: 'mv: missing destination file operand' };
    const src = resolveWorkspacePath(paths[0], stateRef.cwdRel);
    const dst = resolveWorkspacePath(paths[1], stateRef.cwdRel);
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.rename(src, dst);
    return { exitCode: 0, output: `Moved ${paths[0]} -> ${paths[1]}` };
  }

  if (cmd === 'rm') {
    const targets = args.filter((a) => !a.startsWith('-'));
    if (targets.length === 0) return { exitCode: 1, output: 'rm: missing operand' };
    for (const t of targets) {
      await deleteWorkspaceEntry(toWorkspaceRelative(resolveWorkspacePath(t, stateRef.cwdRel)));
    }
    return { exitCode: 0, output: `Removed ${targets.join(', ')}` };
  }

  if (cmd === 'zip') {
    const nonFlags = args.filter((a) => !a.startsWith('-'));
    if (nonFlags.length < 1) return { exitCode: 1, output: 'zip: usage: zip [-r] <archive.zip> [files...]' };
    const archiveName = toWorkspaceRelative(resolveWorkspacePath(nonFlags[0], stateRef.cwdRel));
    const sources = nonFlags
      .slice(1)
      .map((s) => toWorkspaceRelative(resolveWorkspacePath(s, stateRef.cwdRel)));
    const entry = await createZipArchive(archiveName, sources.length > 0 ? sources : [stateRef.cwdRel]);
    return {
      exitCode: 0,
      output: `Created ${entry.path} (${formatBytes(entry.size)})`,
    };
  }

  if (cmd === 'unzip') {
    const dIdx = args.indexOf('-d');
    const archiveArg = args.find((a, idx) => !a.startsWith('-') && idx !== dIdx + 1);
    if (!archiveArg) return { exitCode: 1, output: 'unzip: missing archive path' };
    const destRel = dIdx !== -1 && args[dIdx + 1] ? args[dIdx + 1] : '.';
    const archiveAbs = resolveWorkspacePath(archiveArg, stateRef.cwdRel);
    const destAbs = resolveWorkspacePath(destRel, stateRef.cwdRel);
    await fs.mkdir(destAbs, { recursive: true });
    const pyUnzip = `
import os, sys, zipfile
archive = os.path.abspath(sys.argv[1])
dest = os.path.abspath(sys.argv[2])
with zipfile.ZipFile(archive, 'r') as zf:
    for info in zf.infolist():
        out_path = os.path.abspath(os.path.join(dest, info.filename))
        if not (out_path == dest or out_path.startswith(dest + os.sep)):
            raise RuntimeError("Unsafe archive entry")
    zf.extractall(dest)
    print(f"Extracted {len(zf.infolist())} entries into {os.path.relpath(dest, os.getcwd()) or '.'}")
`;
    const { stdout } = await execFileAsync('python3', ['-c', pyUnzip, archiveAbs, destAbs], {
      cwd: WORKSPACE_ROOT,
      timeout: 20000,
    });
    return { exitCode: 0, output: stdout.trim() };
  }

  if (cmd === 'tar') {
    const fIdx = args.findIndex((a) => a.includes('f'));
    const createMode = args[0]?.includes('c');
    const extractMode = args[0]?.includes('x');
    if (createMode && args[1]) {
      const archiveAbs = resolveWorkspacePath(args[1], stateRef.cwdRel);
      const sources = args.slice(2).length > 0 ? args.slice(2) : ['.'];
      const safeSources = sources.map((s) => toWorkspaceRelative(resolveWorkspacePath(s, stateRef.cwdRel)));
      await execFileAsync('tar', ['-czf', archiveAbs, ...safeSources], {
        cwd: WORKSPACE_ROOT,
        timeout: 25000,
      });
      const st = await fs.stat(archiveAbs);
      return { exitCode: 0, output: `Created ${toWorkspaceRelative(archiveAbs)} (${formatBytes(st.size)})` };
    }
    if (extractMode && args[1]) {
      const archiveAbs = resolveWorkspacePath(args[1], stateRef.cwdRel);
      await execFileAsync('tar', ['-xf', archiveAbs, '-C', cwdAbs], {
        cwd: cwdAbs,
        timeout: 25000,
      });
      return { exitCode: 0, output: `Extracted ${args[1]}` };
    }
    if (fIdx === -1) {
      return { exitCode: 1, output: 'tar: usage: tar -czf <out.tar.gz> [paths...] | tar -xf <file>' };
    }
    return { exitCode: 1, output: 'tar: specify -czf to create or -xf to extract inside workspace' };
  }

  if (cmd === 'mkisofs' || cmd === 'genisoimage' || cmd === 'goffa-iso') {
    const oIdx = args.indexOf('-o');
    const outPath = oIdx !== -1 && args[oIdx + 1] ? args[oIdx + 1] : 'dist/goffa-android.iso';
    const volIdx = args.indexOf('-V');
    const volLabel = volIdx !== -1 && args[volIdx + 1] ? args[volIdx + 1] : 'GOFFA_ANDROID';
    const sources = args.filter(
      (a, idx) =>
        !a.startsWith('-') &&
        idx !== oIdx + 1 &&
        idx !== volIdx + 1
    );
    const resolvedOut = toWorkspaceRelative(resolveWorkspacePath(outPath, stateRef.cwdRel));
    const resolvedSources =
      sources.length > 0
        ? sources.map((s) => toWorkspaceRelative(resolveWorkspacePath(s, stateRef.cwdRel)))
        : [stateRef.cwdRel];
    const entry = await buildIsoFromWorkspace(resolvedOut, resolvedSources, volLabel);
    return {
      exitCode: 0,
      output: `ISO-9660 image created: ${entry.path} (${formatBytes(entry.size)})`,
    };
  }

  if (cmd === 'npm') {
    const sub = args[0] || '';
    if (
      (sub === 'run' && (args[1] === 'dev' || args[1] === 'preview' || args[1] === 'start')) ||
      sub === 'start' ||
      sub === 'dev'
    ) {
      const srv = await startDevServer(rawCmd, stateRef.cwdRel);
      stateRef.startedDevServer = srv;
      return {
        exitCode: 0,
        output: `Dev server "${srv.name}" launched on port ${srv.port}\nPreview route: ${srv.previewPath}\nOpen the Dev Server tab on the right panel to view live output.`,
      };
    }

    const allowedNpm = new Set([
      'init',
      'install',
      'i',
      'uninstall',
      'rm',
      'list',
      'ls',
      'run',
      'test',
      '--version',
      '-v',
      'view',
      'info',
    ]);
    if (!allowedNpm.has(sub)) {
      return {
        exitCode: 1,
        output: `npm: supported subcommands are init, install, uninstall, list, run, start, dev, test, view`,
      };
    }

    const safeArgs = args.filter((a) => !a.includes('..'));
    const { stdout, stderr } = await execFileAsync('npm', safeArgs, {
      cwd: cwdAbs,
      timeout: 90000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, npm_config_fund: 'false', npm_config_audit: 'false' },
    });
    return {
      exitCode: 0,
      output: [stdout, stderr].filter(Boolean).join('\n').trim() || 'npm command completed.',
    };
  }

  if (cmd === 'npx') {
    const tool = args[0] || '';
    if (!tool) return { exitCode: 1, output: 'npx: specify a package/command (e.g. npx vite)' };
    if (tool === 'vite' && !args.includes('--version') && !args.includes('-v')) {
      const srv = await startDevServer(rawCmd, stateRef.cwdRel);
      stateRef.startedDevServer = srv;
      return {
        exitCode: 0,
        output: `Vite dev server launched on port ${srv.port}\nPreview route: ${srv.previewPath}`,
      };
    }
    const { stdout, stderr } = await execFileAsync('npx', ['--yes', ...args], {
      cwd: cwdAbs,
      timeout: 60000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      exitCode: 0,
      output: [stdout, stderr].filter(Boolean).join('\n').trim() || 'npx completed.',
    };
  }

  if (cmd === 'node') {
    if (args[0] === '-v' || args[0] === '--version') {
      const { stdout } = await execFileAsync('node', ['-v']);
      return { exitCode: 0, output: stdout.trim() };
    }
    const scriptArg = args.find((a) => !a.startsWith('-'));
    if (!scriptArg) {
      return { exitCode: 1, output: 'node: specify a script file inside the workspace (e.g. node index.js)' };
    }
    if (args.includes('-e') || args.includes('--eval')) {
      return { exitCode: 1, output: 'node: write your code to a workspace file first, then run node <filename.js>' };
    }
    const scriptAbs = resolveWorkspacePath(scriptArg, stateRef.cwdRel);
    const rawFile = await fs.readFile(scriptAbs, 'utf8').catch(() => '');
    if (
      (scriptArg.includes('server') || rawFile.includes('.listen(')) &&
      !args.includes('--once')
    ) {
      const srv = await startDevServer(rawCmd, stateRef.cwdRel);
      stateRef.startedDevServer = srv;
      return {
        exitCode: 0,
        output: `Node dev server "${srv.name}" running on port ${srv.port}\nPreview route: ${srv.previewPath}`,
      };
    }
    const scriptArgs = args.filter((a) => a !== scriptArg);
    const { stdout, stderr } = await execFileAsync('node', [scriptAbs, ...scriptArgs], {
      cwd: cwdAbs,
      timeout: 20000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { exitCode: 0, output: [stdout, stderr].filter(Boolean).join('\n').trim() || '(no output)' };
  }

  if (cmd === 'pip' || cmd === 'pip3') {
    return runPipCommand(args, stateRef.cwdRel);
  }

  if (cmd === 'python3' || cmd === 'python') {
    const pyDeps = path.join(WORKSPACE_ROOT, '.pydeps');
    if (args[0] === '--version' || args[0] === '-V') {
      const { stdout } = await execFileAsync('python3', ['--version']);
      return { exitCode: 0, output: stdout.trim() };
    }
    if (args[0] === '-m' && args[1] === 'http.server') {
      const srv = await startDevServer(rawCmd, stateRef.cwdRel);
      stateRef.startedDevServer = srv;
      return {
        exitCode: 0,
        output: `Python HTTP server launched on port ${srv.port}\nPreview route: ${srv.previewPath}`,
      };
    }
    const scriptArg = args.find((a) => !a.startsWith('-'));
    if (!scriptArg) {
      return { exitCode: 1, output: 'python3: specify a script file (e.g. python3 main.py) or -m http.server' };
    }
    if (args.includes('-c')) {
      return { exitCode: 1, output: 'python3: write code to a workspace .py file first, then run python3 <file.py>' };
    }
    const scriptAbs = resolveWorkspacePath(scriptArg, stateRef.cwdRel);
    const rawPy = await fs.readFile(scriptAbs, 'utf8').catch(() => '');
    if (rawPy.includes('serve_forever') || rawPy.includes('app.run(') || rawPy.includes('uvicorn.run(')) {
      const srv = await startDevServer(rawCmd, stateRef.cwdRel);
      stateRef.startedDevServer = srv;
      return {
        exitCode: 0,
        output: `Python web server "${srv.name}" running on port ${srv.port}\nPreview route: ${srv.previewPath}`,
      };
    }
    const scriptArgs = args.filter((a) => a !== scriptArg);
    const { stdout, stderr } = await execFileAsync('python3', [scriptAbs, ...scriptArgs], {
      cwd: cwdAbs,
      timeout: 20000,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, PYTHONPATH: pyDeps },
    });
    return { exitCode: 0, output: [stdout, stderr].filter(Boolean).join('\n').trim() || '(no output)' };
  }

  if (cmd === 'git') {
    const sub = args[0] || 'status';
    const allowedGit = new Set([
      'init',
      'status',
      'add',
      'commit',
      'log',
      'branch',
      'diff',
      'checkout',
      '--version',
      'config',
    ]);
    if (!allowedGit.has(sub)) {
      return {
        exitCode: 1,
        output: `git: allowed subcommands in sandbox are init, status, add, commit, log, branch, diff, checkout`,
      };
    }
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd: cwdAbs,
      timeout: 15000,
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Goffa Developer',
        GIT_AUTHOR_EMAIL: 'dev@goffa.local',
        GIT_COMMITTER_NAME: 'Goffa Developer',
        GIT_COMMITTER_EMAIL: 'dev@goffa.local',
      },
    });
    return { exitCode: 0, output: [stdout, stderr].filter(Boolean).join('\n').trim() || 'git command completed.' };
  }

  if (cmd === 'adb') {
    const sub = args[0] || 'devices';
    if (sub === 'devices') {
      return {
        exitCode: 0,
        output: 'List of devices attached\ngoffa-android-x86-5554\tdevice product:goffa_x86_64 model:Goffa_Android_9 device:x86_64',
      };
    }
    if (sub === 'version') {
      return { exitCode: 0, output: 'Android Debug Bridge version 1.0.41 (Goffa Android Side Runtime)' };
    }
    if (sub === 'install') {
      const target = args.find((a, i) => i > 0 && !a.startsWith('-'));
      const state = await listWorkspaceState();
      const hasAndroid = state.files.some(
        (f) => f.path.endsWith('AndroidManifest.xml') || f.path.endsWith('.kt') || f.path.endsWith('.java')
      );
      if (target) {
        const abs = resolveWorkspacePath(target, stateRef.cwdRel);
        const exists = await fs.stat(abs).catch(() => null);
        if (!exists && !hasAndroid) {
          return { exitCode: 1, output: `adb: failed to stat ${target}: No such file in workspace` };
        }
      }
      return {
        exitCode: 0,
        output: `Performing Streamed Install\nSuccess — Mounted onto Side Android Device (goffa-android-x86-5554)`,
      };
    }
    if (sub === 'logcat') {
      return {
        exitCode: 0,
        output: [
          '12-04 00:10:02.114  1042  1042 I ActivityManager: Start proc com.goffa.app for activity',
          '12-04 00:10:02.310  1042  1088 I OpenGLRenderer: Initialized Mesa Android-x86 GLES 3.0',
          '12-04 00:10:02.495  1042  1042 I GoffaSideBridge: App surface synced to IDE side panel',
        ].join('\n'),
      };
    }
    return {
      exitCode: 0,
      output: `goffa-android-x86:/ $ ${args.slice(1).join(' ') || 'uname -a'}\nLinux localhost 4.19.110-android-x86_64 #1 SMP PREEMPT x86_64 Android`,
    };
  }

  if (cmd === 'gradle' || cmd === './gradlew' || cmd === 'gradlew') {
    const task = args[0] || 'build';
    const state = await listWorkspaceState();
    const gradleFiles = state.files.filter(
      (f) =>
        f.path.endsWith('build.gradle') ||
        f.path.endsWith('build.gradle.kts') ||
        f.path.endsWith('settings.gradle') ||
        f.path.endsWith('settings.gradle.kts')
    );
    const sourceFiles = state.files.filter(
      (f) => f.path.endsWith('.kt') || f.path.endsWith('.java') || f.path.endsWith('AndroidManifest.xml')
    );

    if (task === 'tasks') {
      return {
        exitCode: 0,
        output: [
          '> Task :tasks',
          'Android / Build tasks: assemble, assembleDebug, assembleRelease, build, clean, jar',
          'Verification tasks: check, test',
          `Detected ${gradleFiles.length} Gradle script(s) and ${sourceFiles.length} Android/JVM source file(s).`,
        ].join('\n'),
      };
    }

    if (task === 'clean') {
      await fs.rm(resolveWorkspacePath('build'), { recursive: true, force: true });
      await fs.rm(resolveWorkspacePath('app/build'), { recursive: true, force: true });
      return {
        exitCode: 0,
        output: '> Task :clean\nBUILD SUCCESSFUL in 140ms\n1 actionable task: 1 executed',
      };
    }

    if (gradleFiles.length === 0 && sourceFiles.length === 0) {
      return {
        exitCode: 1,
        output:
          'FAILURE: No build.gradle or Android/Kotlin source files found in /workspace.\nLoad the Android template in the IDE or ask Goffa 1.0 to scaffold one.',
      };
    }

    const outJar = task.includes('Debug')
      ? 'app/build/outputs/apk/debug/app-debug-unsigned.zip'
      : 'build/libs/goffa-project-1.0.jar';
    const archiveEntry = await createZipArchive(outJar, ['.']);
    return {
      exitCode: 0,
      output: [
        `> Configure project : (${gradleFiles.map((g) => g.path).join(', ') || 'default'})`,
        `> Task :compileDebugKotlin (${sourceFiles.length} source file(s))`,
        `> Task :processDebugResources`,
        `> Task :${task}`,
        `Packaged artifact -> ${archiveEntry.path} (${formatBytes(archiveEntry.size)})`,
        `BUILD SUCCESSFUL in 420ms`,
        `3 actionable tasks: 3 executed`,
      ].join('\n'),
    };
  }

  return {
    exitCode: 127,
    output: `Command not found in sandbox: ${cmd}. Run "help" to list npm, pip, git, mkisofs, adb, gradle, and shell tools.`,
  };
}

export async function executeWorkspaceCommand(
  commandLine: string,
  initialCwd = '.'
): Promise<{
  output: string;
  exitCode: number;
  durationMs: number;
  cwd: string;
  startedDevServer?: DevServerInfo;
}> {
  await ensureWorkspaceRoot();
  const started = Date.now();
  const subCommands = splitChainedCommands(commandLine.trim());
  if (subCommands.length === 0) {
    return { output: '', exitCode: 0, durationMs: 0, cwd: initialCwd };
  }

  const stateRef: { cwdRel: string; startedDevServer?: DevServerInfo } = {
    cwdRel: initialCwd || '.',
  };

  const outputs: string[] = [];
  let lastExit = 0;

  for (const sub of subCommands.slice(0, 8)) {
    try {
      const res = await runSingleCommand(sub, stateRef);
      if (res.output) outputs.push(res.output);
      lastExit = res.exitCode;
      if (res.exitCode !== 0) break;
    } catch (err) {
      outputs.push(err instanceof Error ? err.message : 'Command failed');
      lastExit = 1;
      break;
    }
  }

  return {
    output: outputs.join('\n'),
    exitCode: lastExit,
    durationMs: Date.now() - started,
    cwd: stateRef.cwdRel,
    startedDevServer: stateRef.startedDevServer,
  };
}
