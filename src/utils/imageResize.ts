import { ChatImage } from '../types/chat';

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

async function compressImageElement(
  img: HTMLImageElement,
  name: string,
  maxDimension: number
): Promise<ChatImage> {
  const width = img.naturalWidth || img.width || 512;
  const height = img.naturalHeight || img.height || 512;
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let mimeType = 'image/webp';
  let dataUrl = canvas.toDataURL('image/webp', 0.88);
  if (!dataUrl.startsWith('data:image/webp')) {
    mimeType = 'image/png';
    dataUrl = canvas.toDataURL('image/png');
  }

  return {
    id: makeId(),
    name,
    mimeType,
    dataUrl,
  };
}

export async function processImageFile(
  file: File,
  maxDimension = 768
): Promise<ChatImage> {
  if (!ALLOWED_MIME_TYPES.has(file.type) && !file.type.startsWith('image/')) {
    throw new Error(`Unsupported file type: ${file.type || 'unknown'}`);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    return await compressImageElement(img, file.name || 'image.png', maxDimension);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processImageFromUrl(
  url: string,
  name: string,
  maxDimension = 768
): Promise<ChatImage> {
  const img = await loadImageElement(url);
  return compressImageElement(img, name, maxDimension);
}
