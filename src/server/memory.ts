import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { MemoryFact } from '../types/chat.ts';

const MEMORY_DIR = path.resolve(process.cwd(), '.goffa-data');
const MEMORY_FILE = path.join(MEMORY_DIR, 'memory.json');
const MAX_MEMORIES = 60;

async function ensureMemoryStore(): Promise<void> {
  await fs.mkdir(MEMORY_DIR, { recursive: true });
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function dedupeKey(text: string): string {
  return normalizeText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .slice(0, 120);
}

export async function listMemories(): Promise<MemoryFact[]> {
  try {
    await ensureMemoryStore();
    const raw = await fs.readFile(MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as MemoryFact[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.text === 'string' && item.text.trim().length > 0)
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .slice(0, MAX_MEMORIES);
  } catch {
    return [];
  }
}

async function saveMemories(facts: MemoryFact[]): Promise<MemoryFact[]> {
  await ensureMemoryStore();
  const trimmed = facts
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
    .slice(0, MAX_MEMORIES);
  await fs.writeFile(MEMORY_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
  return trimmed;
}

export async function addMemoryFact(
  rawText: string,
  category: MemoryFact['category'] = 'note'
): Promise<MemoryFact[]> {
  const text = normalizeText(rawText).slice(0, 260);
  if (!text || text.length < 3) {
    return listMemories();
  }

  const existing = await listMemories();
  const key = dedupeKey(text);
  const now = Date.now();
  const idx = existing.findIndex((item) => dedupeKey(item.text) === key);

  if (idx >= 0) {
    existing[idx] = {
      ...existing[idx],
      text,
      category,
      updatedAt: now,
    };
    return saveMemories(existing);
  }

  const created: MemoryFact = {
    id: `mem_${crypto.randomUUID().slice(0, 10)}`,
    text,
    category,
    createdAt: now,
    updatedAt: now,
  };
  return saveMemories([created, ...existing]);
}

export async function deleteMemoryFact(id: string): Promise<MemoryFact[]> {
  const existing = await listMemories();
  const next = existing.filter((m) => m.id !== id);
  return saveMemories(next);
}

export async function clearMemories(): Promise<MemoryFact[]> {
  return saveMemories([]);
}

export function extractMemoryFactsFromUserText(
  rawText: string
): Array<{ text: string; category: MemoryFact['category'] }> {
  const text = normalizeText(rawText);
  if (!text || text.length < 5) return [];

  const found: Array<{ text: string; category: MemoryFact['category'] }> = [];

  // English name / identity
  const nameEn = text.match(/\b(?:my name is|call me|i am called)\s+([A-Za-z][A-Za-z0-9 _-]{1,32})/i);
  if (nameEn?.[1]) {
    found.push({ text: `User's name is ${nameEn[1].trim()}.`, category: 'profile' });
  }

  // Urdu name: میرا نام ... ہے
  const nameUr = text.match(/میرا\s+نام\s+([^\n۔!؟,]{2,32}?)(?:\s+ہے|$)/);
  if (nameUr?.[1]) {
    found.push({ text: `User's name is ${nameUr[1].trim()}.`, category: 'profile' });
  }

  // Hindi name: मेरा नाम ... है
  const nameHi = text.match(/मेरा\s+नाम\s+([^\n।!?,]{2,32}?)(?:\s+है|$)/);
  if (nameHi?.[1]) {
    found.push({ text: `User's name is ${nameHi[1].trim()}.`, category: 'profile' });
  }

  // Location patterns
  const cityEn = text.match(/\bi\s+(?:live in|am from|stay in)\s+([A-Za-z][A-Za-z\s,]{1,35})/i);
  if (cityEn?.[1]) {
    found.push({ text: `User is based in ${cityEn[1].trim()}.`, category: 'profile' });
  }
  const cityUr = text.match(/میں\s+([^\n۔!؟,]{2,30}?)\s+میں\s+رہتا\s+ہوں|میں\s+([^\n۔!؟,]{2,30}?)\s+سے\s+ہوں/);
  if (cityUr?.[1] || cityUr?.[2]) {
    found.push({
      text: `User is based in ${(cityUr[1] || cityUr[2] || '').trim()}.`,
      category: 'profile',
    });
  }

  // Explicit remember directives (English / Urdu / Hindi)
  const rememberEn = text.match(/\b(?:remember(?:\s+that)?|please\s+remember|don'?t\s+forget)\s+(.{6,180})/i);
  if (rememberEn?.[1]) {
    found.push({ text: rememberEn[1].replace(/[.!?]+$/, '').trim(), category: 'note' });
  }
  const rememberUr = text.match(/(?:یاد\s+رکھنا|یہ\s+یاد\s+رکھو|یاد\s+رکھیں)\s*(?:کہ)?\s*(.{6,180})/);
  if (rememberUr?.[1]) {
    found.push({ text: rememberUr[1].replace(/[۔!?]+$/, '').trim(), category: 'note' });
  }
  const rememberHi = text.match(/(?:याद\s+रखना|यह\s+याद\s+रखो|याद\s+रखें)\s*(?:कि)?\s*(.{6,180})/);
  if (rememberHi?.[1]) {
    found.push({ text: rememberHi[1].replace(/[।!?]+$/, '').trim(), category: 'note' });
  }

  // Language preference cues
  if (/\b(?:speak|talk|reply)\s+(?:to me\s+)?in\s+(urdu|hindi|english)\b/i.test(text)) {
    const langMatch = text.match(/\b(urdu|hindi|english)\b/i);
    if (langMatch?.[1]) {
      found.push({
        text: `User prefers replies in ${langMatch[1]}.`,
        category: 'preference',
      });
    }
  } else if (/اردو\s+میں\s+(?:بات|جواب)/.test(text)) {
    found.push({ text: 'User prefers conversing in Urdu.', category: 'preference' });
  } else if (/हिन्दी|हिंदी\s+में\s+(?:बात|जवाब)/.test(text)) {
    found.push({ text: 'User prefers conversing in Hindi.', category: 'preference' });
  }

  return found;
}

export function buildMemorySystemBlock(
  serverFacts: MemoryFact[],
  clientFacts: string[] = []
): string {
  const combined: string[] = [];
  const seen = new Set<string>();

  for (const item of serverFacts) {
    const k = dedupeKey(item.text);
    if (k && !seen.has(k)) {
      seen.add(k);
      combined.push(item.text);
    }
  }
  for (const txt of clientFacts) {
    const clean = normalizeText(txt);
    const k = dedupeKey(clean);
    if (clean && k && !seen.has(k)) {
      seen.add(k);
      combined.push(clean);
    }
  }

  if (combined.length === 0) return '';
  return `[Goffa Persistent Memory — Remembered Across Sessions]\nUse these remembered details naturally without sounding robotic:\n${combined
    .slice(0, 25)
    .map((f) => `- ${f}`)
    .join('\n')}`;
}
