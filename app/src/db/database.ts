import Dexie, { type Table } from 'dexie';
import type {
  AnsweredQuestionRecord,
  AppSettings,
  BlockedQuestionRecord,
  BookmarkRecord,
  CategoryId,
  CustomDocRecord,
  ExamHistoryRecord,
  FlashcardReviewRecord,
  NoteRecord,
  Question,
  ReadProgressRecord,
  WrongQuestionRecord,
} from '../types';

export const DEFAULT_WEIGHTS: Record<CategoryId, number> = {
  water_core: 55,
  water_rules: 10,
  admin_general: 21,
  party_rules: 5,
  major_codes: 4,
};

const LEGACY_V1_WEIGHTS: Record<CategoryId, number> = {
  water_core: 32,
  water_rules: 18,
  admin_general: 30,
  party_rules: 8,
  major_codes: 12,
};

function isLegacyDefaultWeights(w?: Partial<Record<CategoryId, number>>): boolean {
  if (!w) return false;
  return (
    w.water_core === LEGACY_V1_WEIGHTS.water_core &&
    w.water_rules === LEGACY_V1_WEIGHTS.water_rules &&
    w.admin_general === LEGACY_V1_WEIGHTS.admin_general &&
    w.party_rules === LEGACY_V1_WEIGHTS.party_rules &&
    w.major_codes === LEGACY_V1_WEIGHTS.major_codes
  );
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'light',
  fontSize: 'md',
  lineHeight: 'normal',
  highlightKeywords: true,
  examDate: '',
  mockConfig: {
    singleCount: 25,
    multipleCount: 15,
    judgeCount: 10,
    durationMin: 60,
    weights: { ...DEFAULT_WEIGHTS },
  },
  llmConfig: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  },
};

export class ShuiFaTongDB extends Dexie {
  bookmarks!: Table<BookmarkRecord, number>;
  notes!: Table<NoteRecord, number>;
  readProgress!: Table<ReadProgressRecord, string>;
  wrongQuestions!: Table<WrongQuestionRecord, string>;
  answeredQuestions!: Table<AnsweredQuestionRecord, string>;
  blockedQuestions!: Table<BlockedQuestionRecord, string>;
  examHistory!: Table<ExamHistoryRecord, number>;
  flashcardReviews!: Table<FlashcardReviewRecord, string>;
  customQuestions!: Table<Question, string>;
  customDocs!: Table<CustomDocRecord, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('ShuiFaTongDB');
    this.version(1).stores({
      bookmarks: '++id, &[lawId+articleId], lawId, createdAt',
      notes: '++id, &[lawId+articleId], lawId, updatedAt',
      readProgress: 'lawId, updatedAt',
      wrongQuestions: 'questionId, lawId, category, wrongCount, correctStreak, lastWrongAt',
      examHistory: '++id, finishedAt, score',
      flashcardReviews: 'cardId, lawId, category, nextReviewAt',
      customQuestions: 'id, bankName, type, category, lawId, source, createdAt',
      customDocs: 'id, title, createdAt',
      settings: 'id',
    });
    this.version(2).stores({
      bookmarks: '++id, &[lawId+articleId], lawId, createdAt',
      notes: '++id, &[lawId+articleId], lawId, updatedAt',
      readProgress: 'lawId, updatedAt',
      wrongQuestions: 'questionId, lawId, category, wrongCount, correctStreak, lastWrongAt',
      answeredQuestions: 'questionId, lawId, category, isCorrect, answeredAt',
      examHistory: '++id, finishedAt, score',
      flashcardReviews: 'cardId, lawId, category, nextReviewAt',
      customQuestions: 'id, bankName, type, category, lawId, source, createdAt',
      customDocs: 'id, title, createdAt',
      settings: 'id',
    });
    this.version(3).stores({
      bookmarks: '++id, &[lawId+articleId], lawId, createdAt',
      notes: '++id, &[lawId+articleId], lawId, updatedAt',
      readProgress: 'lawId, updatedAt',
      wrongQuestions: 'questionId, lawId, category, wrongCount, correctStreak, lastWrongAt',
      answeredQuestions: 'questionId, lawId, category, isCorrect, answeredAt',
      blockedQuestions: 'questionId, lawId, category, blockedAt',
      examHistory: '++id, finishedAt, score',
      flashcardReviews: 'cardId, lawId, category, nextReviewAt',
      customQuestions: 'id, bankName, type, category, lawId, source, createdAt',
      customDocs: 'id, title, createdAt',
      settings: 'id',
    });
  }
}

export const db = new ShuiFaTongDB();

export async function getSettings(): Promise<AppSettings> {
  const row = await db.settings.get('default');
  if (!row) return { ...DEFAULT_SETTINGS, mockConfig: { ...DEFAULT_SETTINGS.mockConfig, weights: { ...DEFAULT_WEIGHTS } }, llmConfig: { ...DEFAULT_SETTINGS.llmConfig } };
  return {
    ...DEFAULT_SETTINGS,
    ...row,
    mockConfig: {
      ...DEFAULT_SETTINGS.mockConfig,
      ...(row.mockConfig || {}),
      weights: isLegacyDefaultWeights(row.mockConfig?.weights)
        ? { ...DEFAULT_WEIGHTS }
        : { ...DEFAULT_WEIGHTS, ...(row.mockConfig?.weights || {}) },
    },
    llmConfig: {
      ...DEFAULT_SETTINGS.llmConfig,
      ...(row.llmConfig || {}),
    },
  };
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const cur = await getSettings();
  const next: AppSettings = {
    ...cur,
    ...patch,
    id: 'default',
    mockConfig: patch.mockConfig
      ? { ...cur.mockConfig, ...patch.mockConfig, weights: { ...cur.mockConfig.weights, ...(patch.mockConfig.weights || {}) } }
      : cur.mockConfig,
    llmConfig: patch.llmConfig ? { ...cur.llmConfig, ...patch.llmConfig } : cur.llmConfig,
  };
  await db.settings.put(next);
  return next;
}

/**
 * Pure helper to compute next wrong-book state:
 * - Wrong answer: upsert, increment wrongCount, reset correctStreak to 0.
 * - Correct answer: if currently in wrong-book, increment correctStreak; remove once >= 2.
 */
export function computeWrongBookTransition(
  existing: WrongQuestionRecord | undefined,
  question: Question,
  isCorrect: boolean,
  now: number = Date.now(),
): { action: 'upsert'; record: WrongQuestionRecord } | { action: 'delete' } | { action: 'noop' } {
  if (!isCorrect) {
    return {
      action: 'upsert',
      record: {
        questionId: question.id,
        lawId: question.lawId,
        lawTitle: question.lawTitle,
        category: question.category,
        wrongCount: (existing?.wrongCount ?? 0) + 1,
        correctStreak: 0,
        lastWrongAt: now,
        lastAnsweredAt: now,
        snapshot: question,
      },
    };
  }
  if (!existing) return { action: 'noop' };
  const nextStreak = existing.correctStreak + 1;
  if (nextStreak >= 2) {
    return { action: 'delete' };
  }
  return {
    action: 'upsert',
    record: {
      ...existing,
      correctStreak: nextStreak,
      lastAnsweredAt: now,
    },
  };
}

export async function recordAnswerResult(
  question: Question,
  isCorrect: boolean,
): Promise<'added' | 'removed' | 'updated' | 'noop'> {
  const now = Date.now();
  const prevAns = await db.answeredQuestions.get(question.id);
  await db.answeredQuestions.put({
    questionId: question.id,
    lawId: question.lawId,
    category: question.category,
    isCorrect,
    attempts: (prevAns?.attempts ?? 0) + 1,
    answeredAt: now,
  });

  const existing = await db.wrongQuestions.get(question.id);
  const res = computeWrongBookTransition(existing, question, isCorrect, now);
  if (res.action === 'delete') {
    await db.wrongQuestions.delete(question.id);
    return 'removed';
  }
  if (res.action === 'upsert') {
    await db.wrongQuestions.put(res.record);
    return existing ? 'updated' : 'added';
  }
  return 'noop';
}

export async function resetAnsweredRecords(filter?: {
  category?: string;
  lawId?: string;
  questionIds?: string[];
}): Promise<number> {
  if (!filter) {
    const cnt = await db.answeredQuestions.count();
    await db.answeredQuestions.clear();
    return cnt;
  }
  if (filter.questionIds && filter.questionIds.length > 0) {
    await db.answeredQuestions.bulkDelete(filter.questionIds);
    return filter.questionIds.length;
  }
  if (filter.category) {
    return db.answeredQuestions.where('category').equals(filter.category).delete();
  }
  if (filter.lawId) {
    return db.answeredQuestions.where('lawId').equals(filter.lawId).delete();
  }
  return 0;
}

export async function blockQuestion(q: Question): Promise<void> {
  await db.blockedQuestions.put({
    questionId: q.id,
    lawId: q.lawId,
    lawTitle: q.lawTitle,
    category: q.category,
    type: q.type,
    stem: q.stem,
    blockedAt: Date.now(),
  });
}

export async function unblockQuestion(questionId: string): Promise<void> {
  await db.blockedQuestions.delete(questionId);
}

export async function unblockAllQuestions(): Promise<void> {
  await db.blockedQuestions.clear();
}
