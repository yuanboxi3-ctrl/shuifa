import type {
  CategoryId,
  CustomDocRecord,
  Flashcard,
  LawDocument,
  Manifest,
  Question,
  SearchChunkItem,
  SearchResult,
} from '../types';

const BASE = './data';

let manifestCache: Manifest | null = null;
const lawCache = new Map<string, LawDocument>();
const chunkCache = new Map<CategoryId, SearchChunkItem[]>();
let questionsCache: Question[] | null = null;
let flashcardsCache: Flashcard[] | null = null;

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`加载离线数据失败: ${url} (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function loadManifest(): Promise<Manifest> {
  if (!manifestCache) {
    manifestCache = await fetchJson<Manifest>(`${BASE}/manifest.json`);
  }
  return manifestCache;
}

export async function loadLaw(lawId: string): Promise<LawDocument> {
  const cached = lawCache.get(lawId);
  if (cached) return cached;
  const doc = await fetchJson<LawDocument>(`${BASE}/laws/${lawId}.json`);
  lawCache.set(lawId, doc);
  return doc;
}

export async function loadSearchChunk(category: CategoryId): Promise<SearchChunkItem[]> {
  const cached = chunkCache.get(category);
  if (cached) return cached;
  const chunk = await fetchJson<SearchChunkItem[]>(`${BASE}/search-chunks/${category}.json`);
  chunkCache.set(category, chunk);
  return chunk;
}

export async function loadBuiltinQuestions(): Promise<Question[]> {
  if (!questionsCache) {
    questionsCache = await fetchJson<Question[]>(`${BASE}/questions.json`);
  }
  return questionsCache;
}

export async function loadFlashcards(): Promise<Flashcard[]> {
  if (!flashcardsCache) {
    flashcardsCache = await fetchJson<Flashcard[]>(`${BASE}/flashcards.json`);
  }
  return flashcardsCache;
}

function makeSnippet(text: string, query: string, maxLen = 88): string {
  const flat = text.replace(/\n+/g, ' ');
  const idx = flat.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return flat.slice(0, maxLen) + (flat.length > maxLen ? '…' : '');
  const pad = Math.floor((maxLen - query.length) / 2);
  const start = Math.max(0, idx - pad);
  const end = Math.min(flat.length, idx + query.length + pad);
  let s = flat.slice(start, end);
  if (start > 0) s = '…' + s;
  if (end < flat.length) s = s + '…';
  return s;
}

export async function searchAllStatutes(
  rawQuery: string,
  customDocs: CustomDocRecord[] = [],
  options?: { category?: CategoryId | 'all'; only2026?: boolean; limit?: number },
): Promise<SearchResult[]> {
  const q = rawQuery.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const limit = options?.limit ?? 80;
  const categories: CategoryId[] =
    options?.category && options.category !== 'all'
      ? [options.category]
      : ['water_core', 'water_rules', 'admin_general', 'party_rules', 'major_codes'];

  const results: SearchResult[] = [];

  // Search custom docs first if not restricted to built-in category
  if (!options?.category || options.category === 'all') {
    for (const doc of customDocs) {
      for (const sec of doc.sections) {
        if (
          doc.title.toLowerCase().includes(qLower) ||
          sec.heading.toLowerCase().includes(qLower) ||
          sec.text.toLowerCase().includes(qLower)
        ) {
          results.push({
            lawId: doc.id,
            lawTitle: doc.title,
            category: 'water_core',
            isNew2026: false,
            articleId: sec.id,
            numText: sec.heading,
            snippet: makeSnippet(sec.text, q),
            isCustomDoc: true,
          });
          if (results.length >= limit) return results;
        }
      }
    }
  }

  for (const cat of categories) {
    const chunk = await loadSearchChunk(cat);
    for (let i = 0; i < chunk.length; i++) {
      const item = chunk[i];
      if (options?.only2026 && !item.isNew2026) continue;
      if (
        item.text.toLowerCase().includes(qLower) ||
        item.numText.includes(q) ||
        item.lawTitle.toLowerCase().includes(qLower)
      ) {
        results.push({
          lawId: item.lawId,
          lawTitle: item.lawTitle,
          category: item.category,
          isNew2026: item.isNew2026,
          articleId: item.articleId,
          numText: item.numText,
          snippet: makeSnippet(item.text, q),
        });
        if (results.length >= limit) return results;
      }
    }
  }

  return results;
}
