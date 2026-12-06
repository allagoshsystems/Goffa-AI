import { useState } from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
}

export function BrandMark({ size = 'sm' }: BrandMarkProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'lg'
      ? 'w-14 h-14 rounded-xl'
      : size === 'md'
        ? 'w-9 h-9 rounded-lg'
        : 'w-7 h-7 rounded-md';

  if (failed) {
    return (
      <div
        className={`${dims} shrink-0 flex items-center justify-center bg-teal-700 text-white border border-teal-800/30 dark:bg-teal-600`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2">
          <path d="M12 3L4 8v8l8 5 8-5V8l-8-5z" />
          <path d="M12 12l8-4M12 12v9M12 12L4 8" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src="/src/assets/images/goffa_emblem_1795372396007.jpg"
      alt="Goffa 1.0 architectural geometric emblem"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims} shrink-0 object-cover border border-stone-200 dark:border-zinc-800`}
    />
  );
}
