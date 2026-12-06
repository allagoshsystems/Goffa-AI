import { Check, Copy, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_GOFFA_SYSTEM_MESSAGE, SYSTEM_PRESETS } from '../data/presets';
import type { SystemPreset } from '../types/chat';

interface SystemMessageModalProps {
  isOpen: boolean;
  value: string;
  onClose: () => void;
  onSave: (nextPrompt: string) => void;
}

function targetLabel(target: SystemPreset['targetFamily']): string {
  switch (target) {
    case 'all':
      return 'All engines';
    case 'pro':
      return 'Goffa Pro';
    case 'vision':
      return 'Goffa Vision';
    case 'code':
      return 'Code & Terminal';
  }
}

export function SystemMessageModal({
  isOpen,
  value,
  onClose,
  onSave,
}: SystemMessageModalProps) {
  const [draft, setDraft] = useState(value);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(value);
    }
  }, [isOpen, value]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleApply = () => {
    onSave(draft.trim() || DEFAULT_GOFFA_SYSTEM_MESSAGE);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 shadow-lg overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 dark:border-zinc-800">
          <div>
            <h2
              id="system-modal-title"
              className="text-base font-semibold text-stone-900 dark:text-zinc-100"
            >
              Goffa 1.0 System Message
            </h2>
            <p className="text-xs text-stone-500 dark:text-zinc-400 mt-0.5">
              Configures Goffa 1.0 identity, clear image creation, IDE coding, auto Android ISO, npm/pip dev servers, and 5 GB self-freeing workspace execution.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close system message dialog"
            className="p-2 rounded-lg text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div>
            <div className="text-xs font-medium text-stone-600 dark:text-zinc-400 mb-2">
              System Presets
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SYSTEM_PRESETS.map((preset) => {
                const isSelected = draft.trim() === preset.prompt.trim();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDraft(preset.prompt)}
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/30'
                        : 'border-stone-200 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700 bg-stone-50/50 dark:bg-zinc-950/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-stone-900 dark:text-zinc-100 whitespace-nowrap">
                        {preset.label}
                      </span>
                      <span className="text-xs text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                        {targetLabel(preset.targetFamily)}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 dark:text-zinc-400 mt-1 line-clamp-2">
                      {preset.summary}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="goffa-system-textarea"
                className="text-xs font-medium text-stone-600 dark:text-zinc-400"
              >
                Active System Instructions
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDraft(DEFAULT_GOFFA_SYSTEM_MESSAGE)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
            <textarea
              id="goffa-system-textarea"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={9}
              maxLength={5000}
              className="w-full rounded-lg border border-stone-200 dark:border-zinc-800 bg-stone-50 dark:bg-zinc-950 p-3.5 text-sm text-stone-900 dark:text-zinc-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono"
              placeholder="Enter custom instructions for Goffa 1.0..."
            />
            <div className="flex items-center justify-between mt-1.5 text-xs text-stone-500 dark:text-zinc-400 tabular-nums">
              <span>Includes terminal command & file creation directives.</span>
              <span>{draft.length} / 5000</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-stone-200 dark:border-zinc-800 bg-stone-50/70 dark:bg-zinc-950/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Save System Message
          </button>
        </div>
      </div>
    </div>
  );
}
