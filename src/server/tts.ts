import type { VoiceLanguagePreference } from '../types/chat.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function prepareSpeechText(raw: string): string {
  if (!raw) return '';
  return raw
    // Strip internal Goffa tags
    .replace(/\[THINKING\][\s\S]*?\[\/THINKING\]/gi, ' ')
    .replace(/\[GOFFA_MEMORY:[^\]]+\]/gi, ' ')
    // Replace fenced code blocks so voice doesn't read syntax noisily
    .replace(/```[^\n]*\n[\s\S]*?```/g, ' (code ready on screen) ')
    // Strip inline citations [1], [2]
    .replace(/\[\d+\]/g, '')
    // Markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Raw URLs
    .replace(/https?:\/\/[^\s)]+/gi, '')
    // Markdown formatting symbols
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectChunkLang(
  chunk: string,
  preferred: VoiceLanguagePreference = 'auto'
): 'ur' | 'hi' | 'en' {
  if (/[\u0900-\u097F]/.test(chunk)) {
    return 'hi';
  }
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(chunk)) {
    return 'ur';
  }
  if (preferred === 'ur-PK') {
    // Only use Urdu pronunciation when text isn't plain English or contains Roman Urdu cues
    const romanUrduRe =
      /\b(kya|kaise|hain|hun|hoon|mujhe|aap|tum|acha|achha|theek|shukriya|zaroor|abhi|dekho|batao|karo|raha|rahi|mein|nahi|yaar|bhai|mazay|chalo)\b/i;
    if (romanUrduRe.test(chunk)) return 'ur';
  }
  if (preferred === 'hi-IN') {
    const romanHindiRe =
      /\b(kya|kaise|hai|hoon|mujhe|aap|accha|theek|dhanyavaad|abhi|dekho|batao|karo|raha|rahi|nahi|yaar|bhai|namaste)\b/i;
    if (romanHindiRe.test(chunk)) return 'hi';
  }
  return 'en';
}

export function splitSpeechChunks(text: string, maxLen = 170): string[] {
  const clean = text.trim();
  if (!clean) return [];

  // Split by major sentence delimiters while keeping punctuation attached
  const sentences = clean
    .split(/(?<=[.!?۔؟।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];

  for (const sentence of sentences) {
    if (sentence.length <= maxLen) {
      chunks.push(sentence);
      continue;
    }

    // Break long sentences cleanly on commas or spaces
    const subParts = sentence.split(/(?<=[,،;:])\s+/);
    let current = '';
    for (const part of subParts) {
      if ((current ? `${current} ${part}` : part).length <= maxLen) {
        current = current ? `${current} ${part}` : part;
      } else {
        if (current) chunks.push(current);
        if (part.length <= maxLen) {
          current = part;
        } else {
          // Word-level wrap
          const words = part.split(/\s+/);
          let line = '';
          for (const w of words) {
            if ((line ? `${line} ${w}` : w).length <= maxLen) {
              line = line ? `${line} ${w}` : w;
            } else {
              if (line) chunks.push(line);
              line = w.slice(0, maxLen);
            }
          }
          current = line;
        }
      }
    }
    if (current) chunks.push(current);
  }

  return chunks;
}

async function fetchTtsChunkBuffer(
  chunk: string,
  lang: 'ur' | 'hi' | 'en',
  signal?: AbortSignal
): Promise<Buffer> {
  const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(chunk)}`;
  const res = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500),
    headers: {
      'User-Agent': USER_AGENT,
      Referer: 'https://translate.google.com/',
    },
  });
  if (!res.ok) {
    throw new Error(`TTS service returned ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

export async function synthesizeSpeechMp3(
  rawText: string,
  preferredLang: VoiceLanguagePreference = 'auto',
  signal?: AbortSignal
): Promise<Buffer> {
  const prepared = prepareSpeechText(rawText).slice(0, 1200);
  if (!prepared) {
    throw new Error('Empty speech text.');
  }

  const chunks = splitSpeechChunks(prepared, 170).slice(0, 8);
  const buffers = await Promise.all(
    chunks.map(async (chunk) => {
      if (signal?.aborted) throw new Error('Aborted');
      const lang = detectChunkLang(chunk, preferredLang);
      try {
        return await fetchTtsChunkBuffer(chunk, lang, signal);
      } catch {
        return Buffer.alloc(0);
      }
    })
  );

  const nonEmpty = buffers.filter((b) => b.length > 0);
  if (nonEmpty.length === 0) {
    throw new Error('Could not synthesize voice audio.');
  }

  return Buffer.concat(nonEmpty);
}
