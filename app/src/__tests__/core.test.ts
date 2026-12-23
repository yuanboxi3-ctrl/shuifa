import { describe, expect, it } from 'vitest';
import { scheduleNextReview } from '../services/sm2';
import { computeWrongBookTransition } from '../db/database';
import {
  allocateByWeights,
  computePoolStats,
  detectHorizontalSwipe,
  generateMockExam,
  gradeExam,
  isAnswerCorrect,
  pickPracticeQuestions,
} from '../services/quizEngine';
import { DEFAULT_WEIGHTS } from '../db/database';
import { splitHighlightSegments } from '../services/highlighter';
import { parseQuestionRows } from '../services/importExport';
import type { Question } from '../types';

const sampleQuestion: Question = {
  id: 'q1',
  type: 'single',
  category: 'water_core',
  lawId: 'shuifa',
  lawTitle: '水法',
  articleId: 'a1',
  articleNum: '第一条',
  stem: '测试单选',
  options: [
    { key: 'A', text: '选项A' },
    { key: 'B', text: '选项B' },
  ],
  answer: ['A'],
  explanation: '测试解析',
  source: 'builtin',
};

describe('SM-2 scheduler', () => {
  it('resets interval and schedules 10 min on again', () => {
    const now = 1_000_000;
    const rec = scheduleNextReview(undefined, 'c1', 'shuifa', 'water_core', 'again', now);
    expect(rec.repetitions).toBe(0);
    expect(rec.intervalDays).toBe(0);
    expect(rec.nextReviewAt).toBe(now + 10 * 60 * 1000);
  });

  it('progresses intervals 1 -> 3 -> 7 -> 15 days on good', () => {
    const now = 0;
    const r1 = scheduleNextReview(undefined, 'c1', 'shuifa', 'water_core', 'good', now);
    expect(r1.intervalDays).toBe(1);
    const r2 = scheduleNextReview(r1, 'c1', 'shuifa', 'water_core', 'good', now);
    expect(r2.intervalDays).toBe(3);
    const r3 = scheduleNextReview(r2, 'c1', 'shuifa', 'water_core', 'good', now);
    expect(r3.intervalDays).toBe(7);
    const r4 = scheduleNextReview(r3, 'c1', 'shuifa', 'water_core', 'good', now);
    expect(r4.intervalDays).toBe(15);
  });
});

describe('Wrong book transition (2 consecutive correct auto-removal)', () => {
  it('adds on wrong, increments streak on 1st right, deletes on 2nd right', () => {
    const step1 = computeWrongBookTransition(undefined, sampleQuestion, false, 100);
    expect(step1.action).toBe('upsert');
    if (step1.action !== 'upsert') throw new Error('expected upsert');
    expect(step1.record.wrongCount).toBe(1);
    expect(step1.record.correctStreak).toBe(0);

    const step2 = computeWrongBookTransition(step1.record, sampleQuestion, true, 200);
    expect(step2.action).toBe('upsert');
    if (step2.action !== 'upsert') throw new Error('expected upsert');
    expect(step2.record.correctStreak).toBe(1);

    const step3 = computeWrongBookTransition(step2.record, sampleQuestion, true, 300);
    expect(step3.action).toBe('delete');
  });

  it('resets streak if answered wrong again', () => {
    const w = computeWrongBookTransition(undefined, sampleQuestion, false, 100);
    if (w.action !== 'upsert') throw new Error('expected upsert');
    const r1 = computeWrongBookTransition(w.record, sampleQuestion, true, 200);
    if (r1.action !== 'upsert') throw new Error('expected upsert');
    const w2 = computeWrongBookTransition(r1.record, sampleQuestion, false, 300);
    if (w2.action !== 'upsert') throw new Error('expected upsert');
    expect(w2.record.wrongCount).toBe(2);
    expect(w2.record.correctStreak).toBe(0);
  });
});

describe('Quiz engine', () => {
  it('uses official syllabus category weights summing to 95 (+5 for 习近平法治思想 = 100)', () => {
    expect(DEFAULT_WEIGHTS).toEqual({
      water_core: 55,
      water_rules: 10,
      admin_general: 21,
      party_rules: 5,
      major_codes: 4,
    });
    const alloc = allocateByWeights(95, DEFAULT_WEIGHTS);
    expect(alloc).toEqual(DEFAULT_WEIGHTS);
    expect(Object.values(alloc).reduce((a, b) => a + b, 0)).toBe(95);
  });

  it('allocates weights summing exactly to total', () => {
    const alloc = allocateByWeights(50, {
      water_core: 32,
      water_rules: 18,
      admin_general: 30,
      party_rules: 8,
      major_codes: 12,
    });
    const sum = Object.values(alloc).reduce((a, b) => a + b, 0);
    expect(sum).toBe(50);
    expect(alloc.water_core).toBe(16);
    expect(alloc.admin_general).toBe(15);
  });

  it('generates and grades mock exam with exact-match multiple choice', () => {
    const pool: Question[] = [
      { ...sampleQuestion, id: 's1', type: 'single', answer: ['A'] },
      { ...sampleQuestion, id: 's2', type: 'single', category: 'admin_general', answer: ['B'] },
      { ...sampleQuestion, id: 'm1', type: 'multiple', answer: ['A', 'C'] },
      { ...sampleQuestion, id: 'j1', type: 'judge', answer: ['A'] },
    ];
    const paper = generateMockExam(pool, {
      singleCount: 2,
      multipleCount: 1,
      judgeCount: 1,
      durationMin: 30,
      weights: { water_core: 50, water_rules: 0, admin_general: 50, party_rules: 0, major_codes: 0 },
    });
    expect(paper).toHaveLength(4);
    expect(isAnswerCorrect(pool[2], ['C', 'A'])).toBe(true);
    expect(isAnswerCorrect(pool[2], ['A'])).toBe(false);

    const graded = gradeExam(pool, {
      s1: ['A'], // +2
      s2: ['A'], // 0
      m1: ['A', 'C'], // +2
      j1: ['A'], // +2
    });
    expect(graded.score).toBe(6);
    expect(graded.totalScore).toBe(8);
    expect(graded.correctCount).toBe(3);
  });
});

describe('Keyword highlighter', () => {
  it('highlights authority, modality, deadline, and fine ranges', () => {
    const text = '县级以上人民政府水行政主管部门应当在三十日内处一万元以上五万元以下罚款。';
    const segs = splitHighlightSegments(text);
    const kinds = new Set(segs.map((s) => s.kind));
    expect(kinds.has('authority')).toBe(true);
    expect(kinds.has('modality')).toBe(true);
    expect(kinds.has('deadline_fine')).toBe(true);
    expect(segs.map((s) => s.text).join('')).toBe(text);
  });
});

describe('External question bank parser', () => {
  it('parses Chinese header rows for single, multiple, and judge items', () => {
    const { questions, skipped } = parseQuestionRows(
      [
        {
          题型: '单选',
          题干: '水资源属于谁所有？',
          选项A: '国家',
          选项B: '个人',
          选项C: '集体',
          选项D: '企业',
          答案: 'A',
          解析: '水法第三条',
        },
        {
          题型: '多选',
          题干: '多选测试',
          选项A: '一',
          选项B: '二',
          选项C: '三',
          答案: 'AC',
        },
        {
          题型: '判断',
          题干: '判断测试',
          答案: '正确',
        },
        {
          题型: '单选',
          题干: '',
        },
      ],
      '测试题库',
    );
    expect(skipped).toBe(1);
    expect(questions).toHaveLength(3);
    expect(questions[0].answer).toEqual(['A']);
    expect(questions[1].answer).toEqual(['A', 'C']);
    expect(questions[2].answer).toEqual(['A']);
    expect(questions[2].options).toHaveLength(2);
  });
});

describe('Quiz progress stats, unanswered priority, and swipe gesture', () => {
  it('computes done/remaining/accuracy accurately', () => {
    const pool: Question[] = [
      { ...sampleQuestion, id: 'p1' },
      { ...sampleQuestion, id: 'p2' },
      { ...sampleQuestion, id: 'p3' },
    ];
    const answered = {
      p1: { questionId: 'p1', lawId: 'shuifa', category: 'water_core', isCorrect: true, attempts: 1, answeredAt: 1 },
      p2: { questionId: 'p2', lawId: 'shuifa', category: 'water_core', isCorrect: false, attempts: 2, answeredAt: 2 },
    };
    const st = computePoolStats(pool, answered);
    expect(st).toEqual({ total: 3, done: 2, remaining: 1, correct: 1, accuracy: 50 });

    const pick1 = pickPracticeQuestions(pool, answered, 10);
    expect(pick1.allCompleted).toBe(false);
    expect(pick1.questions.map((q) => q.id)).toEqual(['p3']);

    const allDone = {
      ...answered,
      p3: { questionId: 'p3', lawId: 'shuifa', category: 'water_core', isCorrect: true, attempts: 1, answeredAt: 3 },
    };
    const pick2 = pickPracticeQuestions(pool, allDone, 10);
    expect(pick2.allCompleted).toBe(true);
    expect(pick2.questions).toHaveLength(3);
  });

  it('detects predominantly horizontal left/right swipes and ignores vertical scroll', () => {
    expect(detectHorizontalSwipe(-80, 10)).toBe('left');
    expect(detectHorizontalSwipe(90, -15)).toBe('right');
    expect(detectHorizontalSwipe(-30, 5)).toBeNull();
    expect(detectHorizontalSwipe(-70, 90)).toBeNull();
  });
});
