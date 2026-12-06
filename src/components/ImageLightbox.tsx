import { X } from 'lucide-react';
import { useEffect } from 'react';

interface ImageLightboxProps {
  image: { url: string; name: string } | null;
  onClose: () => void;
}

export function ImageLightbox({ image, onClose }: ImageLightboxProps) {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${image.name}`}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute top-4 right-4 p-2 rounded-lg bg-zinc-900/90 text-white hover:bg-zinc-800 border border-zinc-700 cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
      <div
        className="max-w-4xl max-h-[85vh] flex flex-col items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={image.url}
          alt={image.name}
          referrerPolicy="no-referrer"
          className="max-w-full max-h-[80vh] rounded-lg object-contain border border-zinc-800"
        />
        <span className="text-xs text-zinc-300 font-mono">{image.name}</span>
      </div>
    </div>
  );
}
