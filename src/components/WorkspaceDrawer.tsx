import {
  Archive,
  Download,
  FileCode2,
  FolderOpen,
  Play,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import type { TerminalLogEntry, WorkspaceFileEntry } from '../types/chat';

interface WorkspaceDrawerProps {
  isOpen: boolean;
  files: WorkspaceFileEntry[];
  totalBytes: number;
  quotaBytes: number;
  logs: TerminalLogEntry[];
  isRunning: boolean;
  autoExecute: boolean;
  onToggleAutoExecute: () => void;
  onClose: () => void;
  onOpenIde?: () => void;
  onRefresh: () => void;
  onRunCommand: (command: string) => Promise<void>;
  onCreateZip: () => Promise<void>;
  onDeleteFile: (path: string) => Promise<void>;
  onReadFile: (path: string) => Promise<{ path: string; content: string; size: number }>;
  onPruneSpace?: () => Promise<{ freedBytes: number; removedPaths: string[] } | void>;
  onClearLogs: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function WorkspaceDrawer({
  isOpen,
  files,
  totalBytes,
  quotaBytes,
  logs,
  isRunning,
  autoExecute,
  onToggleAutoExecute,
  onClose,
  onOpenIde,
  onRefresh,
  onRunCommand,
  onCreateZip,
  onDeleteFile,
  onReadFile,
  onPruneSpace,
  onClearLogs,
}: WorkspaceDrawerProps) {
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  if (!isOpen) return null;

  const quotaGb = (quotaBytes / (1024 * 1024 * 1024)).toFixed(1);
  const usedPercent = Math.min(100, Math.round((totalBytes / quotaBytes) * 100));

  const submitCommand = async () => {
    const cmd = commandInput.trim();
    if (!cmd || isRunning) return;
    setHistory((prev) => [cmd, ...prev.slice(0, 30)]);
    setHistoryIdx(-1);
    setCommandInput('');
    await onRunCommand(cmd);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitCommand();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const nextIdx = Math.min(history.length - 1, historyIdx + 1);
        setHistoryIdx(nextIdx);
        setCommandInput(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx > 0) {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommandInput(history[nextIdx]);
      } else {
        setHistoryIdx(-1);
        setCommandInput('');
      }
    }
  };

  const handleOpenPreview = async (filePath: string) => {
    setPreviewError(null);
    try {
      const res = await onReadFile(filePath);
      setPreviewFile({ path: res.path, content: res.content });
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Unable to preview file');
    }
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-40 lg:static w-full sm:w-[420px] shrink-0 flex flex-col border-l border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
      <div className="h-14 shrink-0 px-4 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-stone-900 dark:text-zinc-100 whitespace-nowrap">
              Workspace & Terminal
            </div>
            <div className="text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
              {formatBytes(totalBytes)} / {quotaGb} GB ({usedPercent}%) · {files.length} files
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onOpenIde && (
            <button
              type="button"
              onClick={onOpenIde}
              className="px-2 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white dark:bg-teal-600 text-xs font-medium whitespace-nowrap cursor-pointer mr-1"
            >
              Open IDE
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh workspace files"
            className="p-2 rounded-lg text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-900 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace panel"
            className="p-2 rounded-lg text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-stone-100 dark:hover:bg-zinc-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="px-4 py-2.5 border-b border-stone-200 dark:border-zinc-800 flex items-center justify-between gap-2 bg-stone-50/70 dark:bg-zinc-900/40">
        <label className="inline-flex items-center gap-2 text-xs text-stone-700 dark:text-zinc-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoExecute}
            onChange={onToggleAutoExecute}
            className="rounded border-stone-300 text-teal-700 focus:ring-teal-600"
          />
          <span>Auto-apply AI files & commands</span>
        </label>
        <button
          type="button"
          onClick={() => void onCreateZip()}
          disabled={files.length === 0 || isRunning}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white dark:bg-teal-600 dark:hover:bg-teal-500 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Archive className="w-3.5 h-3.5" />
          <span>Bundle ZIP</span>
        </button>
        {onPruneSpace && (
          <button
            type="button"
            onClick={() => void onPruneSpace()}
            disabled={isRunning}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Free Space</span>
          </button>
        )}
      </div>

      <div className="h-[38%] min-h-[160px] flex flex-col border-b border-stone-200 dark:border-zinc-800">
        <div className="px-4 py-2 border-b border-stone-100 dark:border-zinc-900 flex items-center justify-between text-xs font-medium text-stone-600 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Project Files</span>
          </span>
          {previewFile && (
            <button
              type="button"
              onClick={() => setPreviewFile(null)}
              className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Back to list
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          {previewError && (
            <div className="mb-2 px-3 py-2 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {previewError}
            </div>
          )}

          {previewFile ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-mono font-medium text-stone-800 dark:text-zinc-200 truncate">
                  {previewFile.path}
                </span>
                <a
                  href={`/api/workspace/download?path=${encodeURIComponent(previewFile.path)}`}
                  className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              </div>
              <pre className="p-3 rounded-lg bg-stone-950 text-stone-100 text-xs font-mono overflow-x-auto leading-relaxed">
                <code>{previewFile.content}</code>
              </pre>
            </div>
          ) : files.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6 text-xs text-stone-500 dark:text-zinc-400">
              <p>No workspace files yet.</p>
              <p className="mt-1">
                Ask Goffa 1.0 to write code, run Gradle commands, or package a ZIP archive.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {files.map((file) => (
                <div
                  key={file.path}
                  className="group flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-stone-100 dark:hover:bg-zinc-900 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenPreview(file.path)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {file.isZip ? (
                      <Archive className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    ) : (
                      <FileCode2 className="w-3.5 h-3.5 text-stone-400 dark:text-zinc-500 shrink-0" />
                    )}
                    <span className="text-xs font-mono text-stone-800 dark:text-zinc-200 truncate">
                      {file.path}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-mono text-stone-400 dark:text-zinc-500 tabular-nums">
                      {formatBytes(file.size)}
                    </span>
                    <a
                      href={`/api/workspace/download?path=${encodeURIComponent(file.path)}`}
                      aria-label={`Download ${file.path}`}
                      className="p-1 rounded text-stone-400 hover:text-teal-700 dark:hover:text-teal-400"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void onDeleteFile(file.path)}
                      aria-label={`Delete ${file.path}`}
                      className="p-1 rounded text-stone-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col bg-stone-950 text-stone-100">
        <div className="px-3.5 py-2 border-b border-zinc-800 flex items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {['ls -la', 'gradle build', 'zip -r bundle.zip .', 'df'].map((quickCmd) => (
              <button
                key={quickCmd}
                type="button"
                onClick={() => void onRunCommand(quickCmd)}
                disabled={isRunning}
                className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-mono text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {quickCmd}
              </button>
            ))}
          </div>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono text-xs">
          {logs.length === 0 ? (
            <div className="text-zinc-500">
              Goffa Terminal ready. Type &quot;help&quot;, &quot;ls -la&quot;, &quot;gradle build&quot;, or &quot;zip -r out.zip .&quot;
            </div>
          ) : (
            logs.map((entry) => (
              <div key={entry.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-teal-400">
                  <span className="break-all">$ {entry.command}</span>
                  <span className="text-[10px] text-zinc-500 tabular-nums shrink-0">
                    exit {entry.exitCode} · {entry.durationMs}ms
                  </span>
                </div>
                {entry.output && (
                  <pre
                    className={`whitespace-pre-wrap break-words leading-relaxed ${
                      entry.exitCode === 0 ? 'text-zinc-200' : 'text-red-300'
                    }`}
                  >
                    {entry.output}
                  </pre>
                )}
              </div>
            ))
          )}
        </div>

        <div className="p-2.5 border-t border-zinc-800 flex items-center gap-2 bg-zinc-900/70">
          <span className="font-mono text-xs text-teal-400 pl-1">$</span>
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Run command (ls, zip, gradle, node, python3)..."
            aria-label="Terminal command input"
            className="flex-1 bg-transparent text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void submitCommand()}
            disabled={!commandInput.trim() || isRunning}
            aria-label="Execute command"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Run</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
