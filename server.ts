import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  ANDROID_ISO_CATALOG,
  DEFAULT_ANDROID_ISO_ID,
  buildIsoFromWorkspace,
  cancelIsoPull,
  getIsoPullProgress,
  pullCatalogIsoToWorkspace,
} from './src/server/androidIso.ts';
import {
  getInternalModel,
  listPublicModels,
  refreshBridgeSession,
  streamGoffaChat,
  transcribeVoiceAudio,
  type IncomingBridgeImage,
  type IncomingBridgeMessage,
} from './src/server/bridge.ts';
import {
  addMemoryFact,
  clearMemories,
  deleteMemoryFact,
  listMemories,
} from './src/server/memory.ts';
import { synthesizeSpeechMp3 } from './src/server/tts.ts';
import { searchLiveWeb } from './src/server/webSearch.ts';
import type { MemoryFact, VoiceLanguagePreference } from './src/types/chat.ts';
import {
  getDevServer,
  handleDevServerProxy,
  listDevServers,
  startDevServer,
  stopAllDevServers,
  stopDevServer,
} from './src/server/devServers.ts';
import {
  createZipArchive,
  deleteWorkspaceEntry,
  ensureWorkspaceRoot,
  executeWorkspaceCommand,
  freeWorkspaceSpace,
  listWorkspaceState,
  readWorkspaceFile,
  resolveWorkspacePath,
  writeWorkspaceFile,
} from './src/server/workspace.ts';
import { DEFAULT_GOFFA_SYSTEM_MESSAGE, SYSTEM_PRESETS } from './src/data/presets.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function validateMessages(raw: unknown): IncomingBridgeMessage[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) {
    return null;
  }

  const parsed: IncomingBridgeMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const obj = item as Record<string, unknown>;
    if (obj.role !== 'user' && obj.role !== 'assistant') return null;
    const text = typeof obj.text === 'string' ? obj.text.slice(0, 16000) : '';

    let images: IncomingBridgeImage[] | undefined;
    if (Array.isArray(obj.images) && obj.images.length > 0) {
      if (obj.images.length > 3) return null;
      images = [];
      for (const imgItem of obj.images) {
        if (!imgItem || typeof imgItem !== 'object') return null;
        const imgObj = imgItem as Record<string, unknown>;
        const dataUrl = typeof imgObj.dataUrl === 'string' ? imgObj.dataUrl : '';
        const mimeType = typeof imgObj.mimeType === 'string' ? imgObj.mimeType : '';
        if (!DATA_IMAGE_RE.test(dataUrl) || dataUrl.length > 6_000_000) {
          return null;
        }
        images.push({
          mimeType,
          dataUrl,
          moderationToken:
            typeof imgObj.moderationToken === 'string' ? imgObj.moderationToken : undefined,
        });
      }
    }

    if (!text.trim() && (!images || images.length === 0)) {
      return null;
    }

    parsed.push({
      role: obj.role,
      text,
      images,
    });
  }

  return parsed;
}

async function startServer() {
  await ensureWorkspaceRoot();
  await freeWorkspaceSpace(0).catch(() => {});
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self)');
    next();
  });
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'goffa-ai', version: '1.0.0', timestamp: Date.now() });
  });

  app.get('/api/models', (_req: Request, res: Response) => {
    res.json({
      models: listPublicModels(),
      defaultModelId: 'goffa-pro',
    });
  });

  app.get('/api/system-presets', (_req: Request, res: Response) => {
    res.json({
      defaultSystemMessage: DEFAULT_GOFFA_SYSTEM_MESSAGE,
      presets: SYSTEM_PRESETS,
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const modelId = typeof body.modelId === 'string' ? body.modelId : 'goffa-pro';
    if (!getInternalModel(modelId)) {
      res.status(400).json({ error: 'Unsupported engine selected.' });
      return;
    }

    const messages = validateMessages(body.messages);
    if (!messages) {
      res.status(400).json({
        error: 'Messages must be a non-empty conversation with valid text or PNG/JPEG/WebP images.',
      });
      return;
    }

    const systemMessage =
      typeof body.systemMessage === 'string' ? body.systemMessage.slice(0, 5000) : undefined;
    const generateImage = Boolean(body.generateImage);
    const webSearch = Boolean(body.webSearch);
    const voiceMode = Boolean(body.voiceMode);
    const rawLang = typeof body.voiceLanguage === 'string' ? body.voiceLanguage : 'auto';
    const voiceLanguage: VoiceLanguagePreference =
      rawLang === 'ur-PK' || rawLang === 'hi-IN' || rawLang === 'en-US' ? rawLang : 'auto';
    const memoryFacts = Array.isArray(body.memoryFacts)
      ? body.memoryFacts.filter((f): f is string => typeof f === 'string').slice(0, 25)
      : undefined;
    const conversationSummary =
      typeof body.conversationSummary === 'string'
        ? body.conversationSummary.slice(0, 2000)
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      abortController.abort();
    });

    const writeEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    await streamGoffaChat(
      {
        modelId,
        systemMessage,
        generateImage,
        webSearch,
        voiceMode,
        voiceLanguage,
        memoryFacts,
        conversationSummary,
        messages,
        signal: abortController.signal,
      },
      {
        onChunk: (text) => writeEvent('chunk', { text }),
        onImage: (image) => writeEvent('image', { image }),
        onStatus: (status) => writeEvent('status', status),
        onMemory: (memories) => writeEvent('memory', { memories }),
        onTitle: (title) => writeEvent('title', { title }),
        onModerationTokens: (tokens) => writeEvent('moderation', { tokens }),
        onDone: () => {
          writeEvent('done', { ok: true });
          if (!res.writableEnded) res.end();
        },
        onError: (message, code) => {
          writeEvent('error', { message, code });
          if (!res.writableEnded) res.end();
        },
      }
    );
  });

  // Live Web Search endpoint
  app.post('/api/search', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const query = typeof body?.query === 'string' ? body.query.trim().slice(0, 200) : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    try {
      const sources = await searchLiveWeb(query);
      res.json({ sources });
    } catch {
      res.status(502).json({ error: 'Live web search is temporarily unavailable.' });
    }
  });

  // Natural Multilingual Voice TTS (Urdu / Hindi / English)
  app.post('/api/voice/tts', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1400) : '';
    const rawLang = typeof body?.lang === 'string' ? body.lang : 'auto';
    const lang: VoiceLanguagePreference =
      rawLang === 'ur-PK' || rawLang === 'hi-IN' || rawLang === 'en-US' ? rawLang : 'auto';
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const mp3Buffer = await synthesizeSpeechMp3(text, lang, controller.signal);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(mp3Buffer);
    } catch {
      if (!res.headersSent) {
        res.status(503).json({ error: 'Voice synthesis unavailable.' });
      }
    }
  });

  // Recorded Microphone Clip Transcription Backup (when browser SpeechRecognition is unavailable)
  app.post('/api/voice/transcribe', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
    const rawLang = typeof body?.lang === 'string' ? body.lang : 'auto';
    const lang: VoiceLanguagePreference =
      rawLang === 'ur-PK' || rawLang === 'hi-IN' || rawLang === 'en-US' ? rawLang : 'auto';

    const allowedAudioMimes = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/ogg',
      'audio/wav',
      'audio/mpeg',
      'audio/x-m4a',
    ]);
    if (!rawBase64 || rawBase64.length > 6_500_000 || !allowedAudioMimes.has(rawMime)) {
      res.status(400).json({ error: 'Invalid audio clip.' });
      return;
    }

    try {
      const text = await transcribeVoiceAudio(rawBase64, rawMime, lang);
      if (!text) {
        res.status(422).json({ error: 'No speech detected in audio.' });
        return;
      }
      res.json({ text });
    } catch {
      res.status(503).json({ error: 'Audio clip transcription is unavailable in this environment.' });
    }
  });

  // Persistent Cross-Session Memory API
  app.get('/api/memory', async (_req: Request, res: Response) => {
    try {
      const memories = await listMemories();
      res.json({ memories });
    } catch {
      res.status(500).json({ error: 'Failed to load memories.' });
    }
  });

  app.post('/api/memory', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 260) : '';
    const rawCat = typeof body?.category === 'string' ? body.category : 'note';
    const category: MemoryFact['category'] =
      rawCat === 'profile' || rawCat === 'preference' || rawCat === 'project' ? rawCat : 'note';
    if (!text) {
      res.status(400).json({ error: 'Memory text is required.' });
      return;
    }
    try {
      const memories = await addMemoryFact(text, category);
      res.json({ memories });
    } catch {
      res.status(500).json({ error: 'Failed to save memory.' });
    }
  });

  app.delete('/api/memory/:id', async (req: Request, res: Response) => {
    try {
      const memories = await deleteMemoryFact(req.params.id);
      res.json({ memories });
    } catch {
      res.status(500).json({ error: 'Failed to delete memory.' });
    }
  });

  app.delete('/api/memory', async (_req: Request, res: Response) => {
    try {
      const memories = await clearMemories();
      res.json({ memories });
    } catch {
      res.status(500).json({ error: 'Failed to clear memories.' });
    }
  });

  // Session & Rate-Limit Refresh Controller
  app.post('/api/session/refresh', (_req: Request, res: Response) => {
    const state = refreshBridgeSession();
    res.json(state);
  });

  // Workspace file routes (5 GB self-freeing quota)
  app.get('/api/workspace/files', async (_req: Request, res: Response) => {
    try {
      const state = await listWorkspaceState();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list files' });
    }
  });

  app.post('/api/workspace/prune', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const aggressive = body?.aggressive === undefined ? true : Boolean(body.aggressive);
    try {
      const pruned = await freeWorkspaceSpace(0, aggressive);
      const state = await listWorkspaceState();
      res.json({ ...pruned, ...state });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to free space' });
    }
  });

  app.get('/api/workspace/file', async (req: Request, res: Response) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Missing file path.' });
      return;
    }
    try {
      const data = await readWorkspaceFile(filePath);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not read file' });
    }
  });

  app.post('/api/workspace/file', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const filePath = typeof body?.path === 'string' ? body.path : '';
    const content = typeof body?.content === 'string' ? body.content : '';
    const encoding = body?.encoding === 'base64' ? 'base64' : 'utf8';
    if (!filePath) {
      res.status(400).json({ error: 'Missing file path.' });
      return;
    }
    try {
      const entry = await writeWorkspaceFile(filePath, content, encoding);
      const state = await listWorkspaceState();
      res.json({ entry, ...state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file' });
    }
  });

  app.delete('/api/workspace/file', async (req: Request, res: Response) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Missing file path.' });
      return;
    }
    try {
      await deleteWorkspaceEntry(filePath);
      const state = await listWorkspaceState();
      res.json(state);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete entry' });
    }
  });

  app.post('/api/workspace/zip', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const zipPath = typeof body?.zipPath === 'string' ? body.zipPath : 'goffa-bundle.zip';
    const paths = Array.isArray(body?.paths)
      ? body.paths.filter((p): p is string => typeof p === 'string')
      : ['.'];
    try {
      const entry = await createZipArchive(zipPath, paths);
      const state = await listWorkspaceState();
      res.json({ entry, ...state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create ZIP archive' });
    }
  });

  app.get('/api/workspace/download', (req: Request, res: Response) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Missing file path.' });
      return;
    }
    try {
      const abs = resolveWorkspacePath(filePath);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      res.download(abs, path.basename(abs));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file path' });
    }
  });

  app.post('/api/terminal/run', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const command = typeof body?.command === 'string' ? body.command.slice(0, 2000) : '';
    const cwd = typeof body?.cwd === 'string' ? body.cwd.slice(0, 300) : '.';
    if (!command.trim()) {
      res.status(400).json({ error: 'Command is required.' });
      return;
    }
    try {
      const result = await executeWorkspaceCommand(command, cwd);
      const state = await listWorkspaceState();
      res.json({ ...result, ...state, devServers: listDevServers() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Command execution failed' });
    }
  });

  // Dev Server management & safe reverse preview proxy
  app.get('/api/devserver/list', (_req: Request, res: Response) => {
    res.json({ servers: listDevServers() });
  });

  app.post('/api/devserver/start', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const command = typeof body?.command === 'string' ? body.command.slice(0, 500) : '';
    const cwd = typeof body?.cwd === 'string' ? body.cwd.slice(0, 300) : '.';
    if (!command.trim()) {
      res.status(400).json({ error: 'Dev server command is required.' });
      return;
    }
    try {
      const server = await startDevServer(command, cwd);
      res.json({ server, servers: listDevServers() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start dev server' });
    }
  });

  app.post('/api/devserver/:id/stop', (req: Request, res: Response) => {
    const stopped = stopDevServer(req.params.id);
    res.json({ stopped, servers: listDevServers() });
  });

  app.get('/api/devserver/:id/logs', (req: Request, res: Response) => {
    const server = getDevServer(req.params.id);
    if (!server) {
      res.status(404).json({ error: 'Dev server not found.' });
      return;
    }
    res.json({ server });
  });

  app.use('/preview/:serverId', handleDevServerProxy);

  // Android ISO catalog, safe workspace pull & ISO-9660 builder
  app.get('/api/android/catalog', (_req: Request, res: Response) => {
    res.json({
      catalog: ANDROID_ISO_CATALOG,
      pullProgress: getIsoPullProgress(),
    });
  });

  app.get('/api/android/pull/status', (_req: Request, res: Response) => {
    res.json({ pullProgress: getIsoPullProgress() });
  });

  app.post('/api/android/pull', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawId = typeof body?.catalogId === 'string' ? body.catalogId.trim() : '';
    const catalogId = !rawId || rawId === 'auto' ? DEFAULT_ANDROID_ISO_ID : rawId;
    if (!ANDROID_ISO_CATALOG.some((c) => c.id === catalogId)) {
      res.status(400).json({ error: 'Unknown Android ISO catalog ID.' });
      return;
    }
    void pullCatalogIsoToWorkspace(catalogId).catch((err) => {
      console.error('[androidIso] pull error:', err);
    });
    res.json({ started: true, pullProgress: getIsoPullProgress() });
  });

  app.post('/api/android/pull/cancel', (_req: Request, res: Response) => {
    res.json({ pullProgress: cancelIsoPull() });
  });

  app.post('/api/android/build-iso', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const isoPath = typeof body?.isoPath === 'string' ? body.isoPath : 'dist/goffa-android.iso';
    const paths = Array.isArray(body?.paths)
      ? body.paths.filter((p): p is string => typeof p === 'string')
      : ['.'];
    const volumeLabel = typeof body?.volumeLabel === 'string' ? body.volumeLabel : 'GOFFA_ANDROID';
    try {
      const entry = await buildIsoFromWorkspace(isoPath, paths, volumeLabel);
      const state = await listWorkspaceState();
      res.json({ entry, ...state });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to build ISO image' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Goffa 1.0 server listening on http://0.0.0.0:${PORT}`);
  });

  const cleanup = () => {
    stopAllDevServers();
    server.close();
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

startServer().catch((err) => {
  console.error('Failed to start Goffa 1.0 server:', err);
  process.exit(1);
});
