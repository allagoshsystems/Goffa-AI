import type { AndroidIsoMountInfo } from '../types/chat';

function decodeAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = start; i < start + len && i < bytes.length; i++) {
    const code = bytes[i];
    if (code >= 32 && code <= 126) {
      out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

function inferAndroidMetadata(fileName: string, volumeId: string): { version: string; arch: string } {
  const combined = `${fileName} ${volumeId}`.toLowerCase();
  let version = 'Android 9.0 Pie (x86 Runtime)';
  if (combined.includes('8.1')) version = 'Android 8.1 Oreo (x86)';
  else if (combined.includes('11')) version = 'Android 11 (R)';
  else if (combined.includes('13')) version = 'Android 13 (Tiramisu)';
  else if (combined.includes('14')) version = 'Android 14 (UpsideDownCake)';
  else if (combined.includes('goffa')) version = 'Goffa Android App ISO (API 35)';

  let arch = 'x86_64';
  if (combined.includes('x86_64') || combined.includes('64')) arch = 'x86_64';
  else if (combined.includes('arm64') || combined.includes('aarch64')) arch = 'arm64-v8a';
  else if (combined.includes('x86')) arch = 'x86';

  return { version, arch };
}

/**
 * Reads sectors 16-17 (Primary Volume Descriptor + Boot Record) of any .iso file
 * directly in the browser without loading gigabytes into memory.
 */
export async function inspectIsoFileInBrowser(file: File): Promise<AndroidIsoMountInfo> {
  const sliceSize = Math.min(file.size, 65536);
  const buffer = await file.slice(0, sliceSize).arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let volumeId = file.name.replace(/\.iso$/i, '').toUpperCase().slice(0, 32);
  let systemId = 'ANDROID_ISO_IMAGE';
  let bootable = false;

  // Sector 16 starts at 0x8000 (32768)
  if (bytes.length >= 0x8100) {
    const magic = decodeAscii(bytes, 0x8001, 5);
    if (magic === 'CD001') {
      const parsedSys = decodeAscii(bytes, 0x8008, 32);
      const parsedVol = decodeAscii(bytes, 0x8028, 32);
      if (parsedSys) systemId = parsedSys;
      if (parsedVol) volumeId = parsedVol;
    }
  }

  // Sector 17 (0x8800): Check El Torito boot record or Android hybrid header
  if (bytes.length >= 0x8850) {
    const s17 = decodeAscii(bytes, 0x8801, 64);
    if (s17.includes('EL TORITO') || bytes[0x8800] === 0) {
      bootable = true;
    }
  }

  // Check MBR signature 0x55AA at 510 for hybrid bootable ISOs (like Android-x86)
  if (bytes.length >= 512 && bytes[510] === 0x55 && bytes[511] === 0xaa) {
    bootable = true;
  }

  const meta = inferAndroidMetadata(file.name, volumeId);

  return {
    id: `iso_${Date.now()}`,
    fileName: file.name,
    volumeId: volumeId || 'ANDROID_ISO',
    systemId,
    sizeBytes: file.size,
    source: 'browser-file',
    bootable,
    androidVersion: meta.version,
    arch: meta.arch,
    mountedAt: Date.now(),
  };
}
