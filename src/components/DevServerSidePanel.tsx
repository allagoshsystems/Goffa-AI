import {
  ExternalLink,
  Monitor,
  Play,
  RefreshCw,
  Server,
  Smartphone,
  Square,
  Terminal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DevServerInfo, WorkspaceFileEntry } from '../types/chat';

interface DevServerSidePanelProps {
  servers: DevServerInfo[];
  workspaceFiles: WorkspaceFileEntry[];
  onStartServer: (command: string) => Promise<DevServerInfo | null>;
  onStopServer: (id: string) => Promise<void>;
  onRefreshServers: () => Promise<void>;
}

export function DevServerSidePanel({
  servers,
  workspaceFiles,
  onStartServer,
  onStopServer,
  onRefreshServers,
}: DevServerSidePanelProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const [reloadTick, setReloadTick] = useState(0);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [customCmd, setCustomCmd] = useState('');
  const [starting, setStarting] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeServer =
    servers.find((s) => s.id === selectedId) ||
    servers.find((s) => s.status === 'running' || s.status === 'starting') ||
    servers[0] ||
    null;

  useEffect(() => {
    if (activeServer && activeServer.id !== selectedId) {
      setSelectedId(activeServer.id);
    }
  }, [activeServer, selectedId]);

  const hasPackageJson = workspaceFiles.some((f) => f.path === 'package.json');
  const hasServerJs = workspaceFiles.some((f) => f.path === 'server.js' || f.path === 'server.ts');
  const hasAppPy = workspaceFiles.some((f) => f.path === 'app.py' || f.path === 'main.py');
  const hasIndexHtml = workspaceFiles.some((f) => f.path === 'index.html');

  const handleLaunch = async (cmd: string) => {
    setError(null);
    setStarting(true);
    try {
      const srv = await onStartServer(cmd);
      if (srv) {
        setSelectedId(srv.id);
        setReloadTick((t) => t + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start dev server');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-stone-50 dark:bg-zinc-950">
      <div className="px-3.5 py-2.5 border-b border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100 truncate">
              {activeServer ? `${activeServer.name} (:${activeServer.port})` : 'Workspace Dev Servers'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'))}
              aria-label="Toggle responsive viewport"
              className="p-1.5 rounded-md border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {viewport === 'desktop' ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setReloadTick((t) => t + 1);
                void onRefreshServers();
              }}
              aria-label="Reload dev server preview"
              className="p-1.5 rounded-md border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            {activeServer && (
              <button
                type="button"
                onClick={() => void onStopServer(activeServer.id)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {servers.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {servers.map((srv) => (
              <button
                key={srv.id}
                type="button"
                onClick={() => setSelectedId(srv.id)}
                className={`px-2 py-1 rounded text-[11px] font-mono whitespace-nowrap shrink-0 cursor-pointer ${
                  srv.id === activeServer?.id
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'bg-stone-100 dark:bg-zinc-800 text-stone-700 dark:text-zinc-300'
                }`}
              >
                :{srv.port} · {srv.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={customCmd}
            onChange={(e) => setCustomCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customCmd.trim()) {
                void handleLaunch(customCmd.trim());
                setCustomCmd('');
              }
            }}
            placeholder="npm run dev, npx vite, node server.js, python3 app.py..."
            aria-label="Dev server launch command"
            className="flex-1 px-2.5 py-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-950 text-xs font-mono text-stone-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="button"
            disabled={!customCmd.trim() || starting}
            onClick={() => {
              const cmd = customCmd.trim();
              if (!cmd) return;
              setCustomCmd('');
              void handleLaunch(cmd);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white dark:bg-teal-600 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Start</span>
          </button>
        </div>

        {error && (
          <div className="px-2.5 py-1.5 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        {activeServer ? (
          <>
            <div className="px-3 py-1.5 border-b border-stone-200 dark:border-zinc-800 bg-stone-100/70 dark:bg-zinc-900/50 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-mono text-stone-600 dark:text-zinc-400 truncate">
                {activeServer.previewPath} · {activeServer.status}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowLogs((l) => !l)}
                  className="inline-flex items-center gap-1 text-stone-700 dark:text-zinc-300 hover:underline cursor-pointer"
                >
                  <Terminal className="w-3 h-3" />
                  <span>{showLogs ? 'Preview' : 'Logs'}</span>
                </button>
                <a
                  href={activeServer.previewPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Pop Out</span>
                </a>
              </div>
            </div>

            {showLogs ? (
              <div className="flex-1 overflow-y-auto p-3 bg-zinc-950 text-zinc-200 font-mono text-xs space-y-1">
                {activeServer.logs.map((line, i) => (
                  <div key={i} className="whitespace-pre-wrap break-words leading-relaxed">
                    {line}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex-1 overflow-auto p-2 flex items-center justify-center bg-stone-200/50 dark:bg-zinc-900">
                <iframe
                  key={`${activeServer.id}_${reloadTick}`}
                  title={`Live preview of ${activeServer.name}`}
                  src={`${activeServer.previewPath}?_t=${reloadTick}`}
                  className={`bg-white border border-stone-300 dark:border-zinc-700 rounded-lg transition-all ${
                    viewport === 'mobile' ? 'w-[320px] h-[560px]' : 'w-full h-full'
                  }`}
                />
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 p-5 flex flex-col items-center justify-center text-center gap-3">
            <Server className="w-8 h-8 text-stone-400 dark:text-zinc-600" />
            <div>
              <div className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
                No Dev Server Running
              </div>
              <p className="text-xs text-stone-500 dark:text-zinc-400 mt-1 max-w-xs">
                Run <span className="font-mono">npm run dev</span>, <span className="font-mono">npx vite</span>,{' '}
                <span className="font-mono">node server.js</span>, or <span className="font-mono">python3 -m http.server</span> to preview live here.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hasPackageJson && (
                <button
                  type="button"
                  onClick={() => void handleLaunch('npm start')}
                  disabled={starting}
                  className="px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium cursor-pointer"
                >
                  Run npm start
                </button>
              )}
              {hasServerJs && (
                <button
                  type="button"
                  onClick={() => void handleLaunch('node server.js')}
                  disabled={starting}
                  className="px-3 py-1.5 rounded-md bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium cursor-pointer"
                >
                  Run node server.js
                </button>
              )}
              {hasAppPy && (
                <button
                  type="button"
                  onClick={() => void handleLaunch('python3 app.py')}
                  disabled={starting}
                  className="px-3 py-1.5 rounded-md bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium cursor-pointer"
                >
                  Run python3 app.py
                </button>
              )}
              {hasIndexHtml && !hasPackageJson && !hasServerJs && (
                <button
                  type="button"
                  onClick={() => void handleLaunch('python3 -m http.server')}
                  disabled={starting}
                  className="px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium cursor-pointer"
                >
                  Serve Static Site
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
