import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { DevServerInfo } from '../types/chat.ts';
import { WORKSPACE_ROOT, ensureWorkspaceRoot, resolveWorkspacePath, toWorkspaceRelative } from './workspace.ts';

interface ActiveDevServer {
  info: DevServerInfo;
  proc: ChildProcess;
}

const PORT_MIN = 4100;
const PORT_MAX = 4199;
const MAX_LOGS = 200;
const activeServers = new Map<string, ActiveDevServer>();

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, '127.0.0.1');
  });
}

async function allocatePort(): Promise<number> {
  const used = new Set(Array.from(activeServers.values()).map((s) => s.info.port));
  for (let port = PORT_MIN; port <= PORT_MAX; port++) {
    if (used.has(port)) continue;
    if (await isPortFree(port)) return port;
  }
  throw new Error('No free dev server ports available in 4100-4199.');
}

function appendLog(entry: ActiveDevServer, chunk: string) {
  const lines = chunk
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (lines.length === 0) return;
  entry.info.logs.push(...lines);
  if (entry.info.logs.length > MAX_LOGS) {
    entry.info.logs = entry.info.logs.slice(-MAX_LOGS);
  }
}

export function listDevServers(): DevServerInfo[] {
  return Array.from(activeServers.values())
    .map((s) => ({ ...s.info, logs: [...s.info.logs] }))
    .sort((a, b) => b.startedAt - a.startedAt);
}

export function getDevServer(id: string): DevServerInfo | null {
  const entry = activeServers.get(id);
  return entry ? { ...entry.info, logs: [...entry.info.logs] } : null;
}

export function stopDevServer(id: string): boolean {
  const entry = activeServers.get(id);
  if (!entry) return false;
  entry.info.status = 'stopped';
  try {
    entry.proc.kill('SIGTERM');
    setTimeout(() => {
      if (!entry.proc.killed) {
        try {
          entry.proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 1200);
  } catch {
    // ignore
  }
  activeServers.delete(id);
  return true;
}

export function stopAllDevServers(): void {
  for (const id of Array.from(activeServers.keys())) {
    stopDevServer(id);
  }
}

function tokenizeSimple(input: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (q) {
      if (c === q) q = null;
      else cur += c;
    } else if (c === '"' || c === "'") {
      q = c;
    } else if (/\s/.test(c)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += c;
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function resolveCommandAndArgs(
  rawCommand: string,
  cwdAbs: string,
  port: number
): Promise<{ bin: string; args: string[]; label: string }> {
  const tokens = tokenizeSimple(rawCommand.trim());
  if (tokens.length === 0) {
    throw new Error('Empty dev server command.');
  }
  const cmd = tokens[0];
  const rest = tokens.slice(1);

  if (cmd === 'npm') {
    const sub = rest[0] || 'start';
    if (!['run', 'start', 'dev', 'preview'].includes(sub)) {
      throw new Error('Dev server only supports npm start, npm run <script>, or npm run dev.');
    }
    const pkgPath = path.join(cwdAbs, 'package.json');
    try {
      const pkgRaw = await fs.readFile(pkgPath, 'utf8');
      const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
      const scriptName = sub === 'run' ? rest[1] || 'dev' : sub;
      const scriptBody = pkg.scripts?.[scriptName] || '';
      const passViteFlags = scriptBody.includes('vite');
      const args =
        sub === 'run'
          ? ['run', scriptName, ...(passViteFlags ? ['--', '--port', String(port), '--host', '127.0.0.1'] : rest.slice(2))]
          : [sub, ...(passViteFlags ? ['--', '--port', String(port), '--host', '127.0.0.1'] : rest.slice(1))];
      return { bin: 'npm', args, label: `npm ${args.join(' ')}` };
    } catch {
      return { bin: 'npm', args: rest, label: rawCommand };
    }
  }

  if (cmd === 'npx') {
    const tool = rest[0];
    if (!tool || !['vite', 'serve', 'http-server', 'tsx'].includes(tool)) {
      throw new Error('npx dev server supports vite, serve, http-server, or tsx.');
    }
    if (tool === 'vite') {
      return {
        bin: 'npx',
        args: ['--no-install', 'vite', '--port', String(port), '--host', '127.0.0.1', ...rest.slice(1)],
        label: `npx vite --port ${port}`,
      };
    }
    if (tool === 'tsx') {
      const targetFile = rest[1] ? resolveWorkspacePath(rest[1]) : resolveWorkspacePath('server.ts');
      return { bin: 'npx', args: ['--no-install', 'tsx', targetFile], label: `npx tsx ${path.basename(targetFile)}` };
    }
    return { bin: 'npx', args: ['--no-install', ...rest, '-p', String(port)], label: rawCommand };
  }

  if (cmd === 'node') {
    const script = rest.find((a) => !a.startsWith('-'));
    if (!script) throw new Error('Specify a script file inside the workspace (e.g. node server.js).');
    const abs = resolveWorkspacePath(path.relative(WORKSPACE_ROOT, path.resolve(cwdAbs, script)));
    return { bin: 'node', args: [abs], label: `node ${script}` };
  }

  if (cmd === 'python3' || cmd === 'python') {
    if (rest[0] === '-m' && rest[1] === 'http.server') {
      return {
        bin: 'python3',
        args: ['-m', 'http.server', String(port), '--bind', '127.0.0.1'],
        label: `python3 -m http.server ${port}`,
      };
    }
    const script = rest.find((a) => !a.startsWith('-'));
    if (!script) throw new Error('Specify a Python file or -m http.server.');
    const abs = resolveWorkspacePath(path.relative(WORKSPACE_ROOT, path.resolve(cwdAbs, script)));
    return { bin: 'python3', args: [abs], label: `python3 ${script}` };
  }

  throw new Error(`Unsupported dev server command: ${cmd}`);
}

export async function startDevServer(
  rawCommand: string,
  relCwd = '.'
): Promise<DevServerInfo> {
  await ensureWorkspaceRoot();
  const cwdAbs = resolveWorkspacePath(relCwd);
  const stat = await fs.stat(cwdAbs).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Directory not found in workspace: ${relCwd}`);
  }

  // Cap concurrent dev servers at 4
  if (activeServers.size >= 4) {
    const oldest = Array.from(activeServers.values()).sort((a, b) => a.info.startedAt - b.info.startedAt)[0];
    if (oldest) stopDevServer(oldest.info.id);
  }

  const port = await allocatePort();
  const { bin, args, label } = await resolveCommandAndArgs(rawCommand, cwdAbs, port);
  const id = `srv_${crypto.randomBytes(4).toString('hex')}`;

  const pyDepsPath = path.join(WORKSPACE_ROOT, '.pydeps');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    PYTHONPATH: process.env.PYTHONPATH ? `${pyDepsPath}:${process.env.PYTHONPATH}` : pyDepsPath,
    BROWSER: 'none',
  };

  const proc = spawn(bin, args, {
    cwd: cwdAbs,
    env,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const info: DevServerInfo = {
    id,
    name: label,
    command: rawCommand,
    cwd: toWorkspaceRelative(cwdAbs),
    port,
    status: 'starting',
    startedAt: Date.now(),
    previewPath: `/preview/${id}/`,
    logs: [`Starting "${label}" on 127.0.0.1:${port}...`],
  };

  const entry: ActiveDevServer = { info, proc };
  activeServers.set(id, entry);

  proc.stdout?.on('data', (chunk: Buffer) => {
    appendLog(entry, chunk.toString('utf8'));
    if (entry.info.status === 'starting') {
      entry.info.status = 'running';
    }
  });

  proc.stderr?.on('data', (chunk: Buffer) => {
    appendLog(entry, chunk.toString('utf8'));
  });

  proc.on('error', (err) => {
    entry.info.status = 'error';
    appendLog(entry, `Process error: ${err.message}`);
  });

  proc.on('exit', (code) => {
    if (entry.info.status !== 'stopped') {
      entry.info.status = code === 0 ? 'stopped' : 'error';
      appendLog(entry, `Server exited with code ${code ?? 'null'}`);
    }
  });

  // Give server a moment to bind port
  await new Promise((r) => setTimeout(r, 650));
  if (entry.info.status === 'starting') {
    const stillFree = await isPortFree(port);
    if (!stillFree) {
      entry.info.status = 'running';
    }
  }

  return { ...entry.info, logs: [...entry.info.logs] };
}

/**
 * Safely proxies HTTP requests strictly to server-tracked local dev server ports (4100-4199).
 * Rewrites HTML root-relative URLs so Vite/Node/Python apps load cleanly inside `/preview/:id/`.
 */
export function handleDevServerProxy(req: Request, res: Response): void {
  const serverId = req.params.serverId;
  const entry = activeServers.get(serverId);
  if (!entry) {
    res.status(404).send(
      '<html><body style="font-family:system-ui;padding:24px;"><h3>Dev server not found</h3><p>Start a dev server from the IDE terminal or Dev Server panel.</p></body></html>'
    );
    return;
  }

  const prefix = `/preview/${serverId}`;
  const rawSuffix = req.originalUrl.startsWith(prefix)
    ? req.originalUrl.slice(prefix.length) || '/'
    : '/';
  const targetPath = rawSuffix.startsWith('/') ? rawSuffix : `/${rawSuffix}`;

  const proxyHeaders: Record<string, string | string[] | undefined> = {
    ...req.headers,
    host: `127.0.0.1:${entry.info.port}`,
  };
  delete proxyHeaders['accept-encoding'];

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: entry.info.port,
      path: targetPath,
      method: req.method,
      headers: proxyHeaders,
    },
    (proxyRes) => {
      const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase();
      const headers = { ...proxyRes.headers };
      delete headers['content-length'];
      delete headers['x-frame-options'];
      delete headers['content-security-policy'];

      if (contentType.includes('text/html') || contentType.includes('javascript')) {
        const chunks: Buffer[] = [];
        proxyRes.on('data', (c: Buffer) => chunks.push(c));
        proxyRes.on('end', () => {
          let body = Buffer.concat(chunks).toString('utf8');
          if (contentType.includes('text/html')) {
            // Rewrite root-relative src/href and Vite client imports so subpaths work under /preview/:id/
            body = body
              .replace(/(src|href|action)=(["'])\/(?!\/)/gi, `$1=$2${prefix}/`)
              .replace(/from\s+(["'])\/(?!\/)/g, `from $1${prefix}/`);
            if (!/<base\s/i.test(body)) {
              body = body.replace(/<head([^>]*)>/i, `<head$1><base href="${prefix}/" />`);
            }
          } else if (contentType.includes('javascript')) {
            body = body.replace(/from\s+(["'])\/(?!\/)/g, `from $1${prefix}/`);
          }
          res.writeHead(proxyRes.statusCode || 200, headers);
          res.end(body);
        });
        return;
      }

      res.writeHead(proxyRes.statusCode || 200, headers);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).send(
        `<html><body style="font-family:system-ui;padding:24px;"><h3>Connecting to dev server...</h3><p>${err.message}</p></body></html>`
      );
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}
