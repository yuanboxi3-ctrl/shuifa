import type {
  AnsweredQuestionRecord,
  CategoryId,
  CategoryScore,
  MockExamConfig,
  Question,
  QuestionType,
} from '../types';

const ALL_CATS: CategoryId[] = [
  'water_core',
  'water_rules',
  'admin_general',
  'party_rules',
  'major_codes',
];

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function isAnswerCorrect(question: Question, selected: string[] | undefined): boolean {
  if (!selected || selected.length === 0) return false;
  const a = [...new Set(question.answer)].sort().join(',');
  const b = [...new Set(selected)].sort().join(',');
  return a === b;
}

export function getQuestionPoints(_type: QuestionType): number {
  return 2;
}

/** Allocate integer counts summing to total proportionally to weights. */
export function allocateByWeights(
  total: number,
  weights: Record<CategoryId, number>,
): Record<CategoryId, number> {
  const sumW = ALL_CATS.reduce((s, c) => s + Math.max(0, weights[c] ?? 0), 0);
  const out: Record<CategoryId, number> = {
    water_core: 0,
    water_rules: 0,
    admin_general: 0,
    party_rules: 0,
    major_codes: 0,
  };
  if (total <= 0) return out;
  if (sumW <= 0) {
    out.water_core = total;
    return out;
  }

  const remainders: Array<{ cat: CategoryId; rem: number }> = [];
  let assigned = 0;
  for (const cat of ALL_CATS) {
    const exact = (total * Math.max(0, weights[cat] ?? 0)) / sumW;
    const floorVal = Math.floor(exact);
    out[cat] = floorVal;
    assigned += floorVal;
    remainders.push({ cat, rem: exact - floorVal });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  let i = 0;
  while (assigned < total) {
    out[remainders[i % remainders.length].cat] += 1;
    assigned += 1;
    i += 1;
  }
  return out;
}

/** Weighted sampling without replacement using per-law official syllabus weight. */
function weightedSample(items: Question[], count: number, rng: () => number): Question[] {
  const remaining = [...items];
  const picked: Question[] = [];
  while (picked.length < count && remaining.length > 0) {
    const totalW = remaining.reduce((sum, q) => sum + Math.max(0.5, q.lawWeight ?? 1), 0);
    let r = rng() * totalW;
    let idx = 0;
    for (let i = 0; i < remaining.length; i++) {
      r -= Math.max(0.5, remaining[i].lawWeight ?? 1);
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    picked.push(remaining.splice(idx, 1)[0]);
  }
  return picked;
}

function pickWeightedByType(
  pool: Question[],
  type: QuestionType,
  target: number,
  weights: Record<CategoryId, number>,
  rng: () => number,
): Question[] {
  if (target <= 0) return [];
  const typed = shuffle(pool.filter((q) => q.type === type), rng);
  const quotas = allocateByWeights(target, weights);
  const picked: Question[] = [];
  const usedIds = new Set<string>();

  for (const cat of ALL_CATS) {
    const need = quotas[cat];
    if (need <= 0) continue;
    const matches = typed.filter((q) => q.category === cat && !usedIds.has(q.id));
    for (const q of weightedSample(matches, need, rng)) {
      picked.push(q);
      usedIds.add(q.id);
    }
  }

  // Fill any shortfall from remaining pool of same type using lawWeight
  if (picked.length < target) {
    const leftovers = typed.filter((q) => !usedIds.has(q.id));
    for (const q of weightedSample(leftovers, target - picked.length, rng)) {
      picked.push(q);
      usedIds.add(q.id);
    }
  }
  return shuffle(picked, rng);
}

/** Generate a weighted mock exam ordered: single -> multiple -> judge. */
export function generateMockExam(
  pool: Question[],
  config: MockExamConfig,
  rng: () => number = Math.random,
): Question[] {
  const singles = pickWeightedByType(pool, 'single', config.singleCount, config.weights, rng);
  const multiples = pickWeightedByType(pool, 'multiple', config.multipleCount, config.weights, rng);
  const judges = pickWeightedByType(pool, 'judge', config.judgeCount, config.weights, rng);
  return [...singles, ...multiples, ...judges];
}

export interface GradeResult {
  score: number;
  totalScore: number;
  correctCount: number;
  totalCount: number;
  categoryScores: CategoryScore[];
}

export function gradeExam(
  questions: Question[],
  userAnswers: Record<string, string[]>,
): GradeResult {
  let score = 0;
  let totalScore = 0;
  let correctCount = 0;
  const catMap = new Map<string, { correct: number; total: number }>();

  for (const q of questions) {
    const pts = getQuestionPoints(q.type);
    totalScore += pts;
    const ok = isAnswerCorrect(q, userAnswers[q.id]);
    if (ok) {
      score += pts;
      correctCount += 1;
    }
    const prev = catMap.get(q.category) ?? { correct: 0, total: 0 };
    catMap.set(q.category, {
      correct: prev.correct + (ok ? 1 : 0),
      total: prev.total + 1,
    });
  }

  const categoryScores: CategoryScore[] = Array.from(catMap.entries()).map(([category, v]) => ({
    category,
    correct: v.correct,
    total: v.total,
  }));

  return {
    score,
    totalScore,
    correctCount,
    totalCount: questions.length,
    categoryScores,
  };
}

export interface PoolStats {
  total: number;
  done: number;
  remaining: number;
  correct: number;
  accuracy: number;
}

/** Compute done / remaining / accuracy stats for any question pool. */
export function computePoolStats(
  pool: Question[],
  answeredMap: Record<string, AnsweredQuestionRecord>,
): PoolStats {
  const total = pool.length;
  let done = 0;
  let correct = 0;
  for (const q of pool) {
    const rec = answeredMap[q.id];
    if (rec) {
      done += 1;
      if (rec.isCorrect) correct += 1;
    }
  }
  const remaining = Math.max(0, total - done);
  const accuracy = done > 0 ? Math.round((correct / done) * 100) : 0;
  return { total, done, remaining, correct, accuracy };
}

/**
 * Pick practice questions prioritizing unanswered ones first.
 * Falls back to full shuffled review when all questions in the pool are done.
 */
export function pickPracticeQuestions(
  pool: Question[],
  answeredMap: Record<string, AnsweredQuestionRecord>,
  limit?: number,
  rng: () => number = Math.random,
): { questions: Question[]; allCompleted: boolean } {
  const unanswered = pool.filter((q) => !answeredMap[q.id]);
  if (unanswered.length > 0) {
    const chosen = shuffle(unanswered, rng);
    return {
      questions: limit ? chosen.slice(0, limit) : chosen,
      allCompleted: false,
    };
  }
  const all = shuffle(pool, rng);
  return {
    questions: limit ? all.slice(0, limit) : all,
    allCompleted: pool.length > 0,
  };
}

/** Classify a touch gesture into left/right swipe when predominantly horizontal. */
export function detectHorizontalSwipe(
  dx: number,
  dy: number,
  threshold = 55,
): 'left' | 'right' | null {
  if (Math.abs(dx) < threshold) return null;
  if (Math.abs(dx) <= Math.abs(dy) * 1.25) return null;
  return dx < 0 ? 'left' : 'right';
}
