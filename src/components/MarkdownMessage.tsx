import { Check, Copy, FilePlus2, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface CodeBlockProps {
  className?: string;
  node?: { data?: { meta?: string } };
  children?: ReactNode;
  onRunCommand?: (cmd: string) => void;
  onWriteFile?: (filePath: string, content: string) => void;
}

function parseMetaPath(meta?: string, rawCode?: string): string | null {
  if (meta) {
    const match = meta.match(/path=["']?([^"'\s]+)["']?/i);
    if (match?.[1]) return match[1];
  }
  if (rawCode) {
    const firstLine = rawCode.split('\n')[0]?.trim() || '';
    const lineMatch = firstLine.match(/^(?:\/\/|#|--|\/\*)\s*path:\s*([^\s*]+)/i);
    if (lineMatch?.[1]) return lineMatch[1];
  }
  return null;
}

function CodeBlock({
  className,
  node,
  children,
  onRunCommand,
  onWriteFile,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);
  const raw = String(children ?? '').replace(/\n$/, '');
  const match = /language-([\w-]+)/.exec(className || '');
  const isInline = !match && !raw.includes('\n');

  if (isInline) {
    return (
      <code className="px-1.5 py-0.5 rounded bg-stone-200/75 dark:bg-zinc-800 text-[0.86em] font-mono text-stone-900 dark:text-zinc-100">
        {children}
      </code>
    );
  }

  const language = match?.[1] || 'text';
  const filePath = parseMetaPath(node?.data?.meta, raw);
  const isExecBlock =
    language === 'goffa-exec' ||
    language === 'bash' ||
    language === 'sh' ||
    language === 'shell' ||
    language === 'zsh';
  const isFileBlock = language === 'goffa-file' || Boolean(filePath);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleApplyFile = () => {
    if (!onWriteFile || !filePath) return;
    onWriteFile(filePath, raw);
    setApplied(true);
    setTimeout(() => setApplied(false), 2000);
  };

  const handleRun = () => {
    if (!onRunCommand) return;
    onRunCommand(raw);
    setApplied(true);
    setTimeout(() => setApplied(false), 1800);
  };

  return (
    <div className="my-3 rounded-lg border border-stone-200 dark:border-zinc-800 overflow-hidden bg-stone-950 text-stone-100">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-zinc-800 bg-zinc-900/90 text-xs text-zinc-400">
        <span className="font-mono truncate">
          {isFileBlock && filePath ? filePath : language === 'goffa-exec' ? 'terminal' : language}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {isFileBlock && filePath && onWriteFile && (
            <button
              type="button"
              onClick={handleApplyFile}
              className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer rounded px-1.5 py-0.5"
            >
              {applied ? (
                <Check className="w-3.5 h-3.5 text-teal-400" />
              ) : (
                <FilePlus2 className="w-3.5 h-3.5" />
              )}
              <span>{applied ? 'Saved' : 'Write File'}</span>
            </button>
          )}
          {isExecBlock && onRunCommand && (
            <button
              type="button"
              onClick={handleRun}
              className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer rounded px-1.5 py-0.5"
            >
              {applied ? (
                <Check className="w-3.5 h-3.5 text-teal-400" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{applied ? 'Sent' : 'Run Command'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded px-1.5 py-0.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono">
        <code>{raw}</code>
      </pre>
    </div>
  );
}

interface MarkdownMessageProps {
  content: string;
  onRunCommand?: (cmd: string) => void;
  onWriteFile?: (filePath: string, content: string) => void;
}

export function MarkdownMessage({
  content,
  onRunCommand,
  onWriteFile,
}: MarkdownMessageProps) {
  return (
    <div className="goffa-markdown min-w-0 max-w-full text-stone-800 dark:text-zinc-200 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code: ({ className, node, children }) => (
            <CodeBlock
              className={className}
              node={node as { data?: { meta?: string } } | undefined}
              onRunCommand={onRunCommand}
              onWriteFile={onWriteFile}
            >
              {children}
            </CodeBlock>
          ),
          pre: ({ children }) => <>{children}</>,
          table: ({ children }) => (
            <div className="my-3 w-full max-w-full overflow-x-auto rounded-lg border border-stone-200 dark:border-zinc-800">
              <table className="w-full border-collapse text-xs sm:text-sm">{children}</table>
            </div>
          ),
          a: ({ href, children }) => {
            const safeHref =
              typeof href === 'string' && /^https?:\/\//i.test(href) ? href : undefined;
            if (!safeHref) return <span>{children}</span>;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-700 dark:text-teal-400 hover:underline break-all"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
