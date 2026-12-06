import { Brain, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { MemoryFact } from '../types/chat';

interface MemoryModalProps {
  isOpen: boolean;
  memories: MemoryFact[];
  onClose: () => void;
  onAddMemory: (text: string, category: MemoryFact['category']) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onClearMemories: () => Promise<void>;
}

const CATEGORY_LABEL: Record<MemoryFact['category'], string> = {
  profile: 'Profile',
  preference: 'Preference',
  project: 'Project',
  note: 'Note',
};

export function MemoryModal({
  isOpen,
  memories,
  onClose,
  onAddMemory,
  onDeleteMemory,
  onClearMemories,
}: MemoryModalProps) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState<MemoryFact['category']>('note');
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onAddMemory(trimmed, category);
      setText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="goffa-memory-title"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center">
              <Brain className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="goffa-memory-title"
                className="font-display text-base font-semibold text-stone-900 dark:text-zinc-100"
              >
                Goffa Memory
              </h2>
              <p className="text-xs text-stone-500 dark:text-zinc-400 tabular-nums">
                {memories.length} remembered across sessions &amp; refreshes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory manager"
            className="p-2 rounded-lg text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="p-4 border-b border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-950/50 space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Save a personal detail, preference, or project rule..."
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MemoryFact['category'])}
              aria-label="Memory category"
              className="px-2.5 py-2 text-xs rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="note">Note</option>
              <option value="profile">Profile</option>
              <option value="preference">Preference</option>
              <option value="project">Project</option>
            </select>
            <button
              type="submit"
              disabled={!text.trim() || busy}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </div>
          <p className="text-[11px] text-stone-500 dark:text-zinc-400">
            Goffa also automatically remembers names, language choices, and &quot;remember this / یاد رکھنا / याद रखना&quot; statements during voice &amp; text chats.
          </p>
        </form>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {memories.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-500 dark:text-zinc-400">
              No saved memories yet. Tell Goffa your name, language preference, or project details in chat or voice mode.
            </div>
          ) : (
            memories.map((mem) => (
              <div
                key={mem.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-stone-900 dark:text-zinc-100 leading-relaxed">
                    {mem.text}
                  </p>
                  <div className="mt-1 text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
                    <span>{CATEGORY_LABEL[mem.category] || 'Note'}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {new Date(mem.updatedAt || mem.createdAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteMemory(mem.id)}
                  aria-label="Delete memory"
                  className="p-1.5 rounded-md text-stone-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="px-5 py-3 border-t border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          {memories.length > 0 ? (
            <button
              type="button"
              onClick={() => void onClearMemories()}
              className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              Clear All Memory
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-stone-200 dark:border-zinc-700 text-xs font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
