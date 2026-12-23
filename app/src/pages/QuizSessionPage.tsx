import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  EyeOff,
  Flag,
  Grid2x2,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  Article,
  ExamHistoryRecord,
  Manifest,
  Question,
} from '../types';
import { blockQuestion, db, recordAnswerResult } from '../db/database';
import { detectHorizontalSwipe, gradeExam, isAnswerCorrect } from '../services/quizEngine';
import { explainWithAi } from '../services/llmService';
import { loadLaw } from '../services/dataLoader';
import { HighlightedText } from '../components/HighlightedText';

interface Props {
  mode: 'practice' | 'wrong' | 'mock' | 'review';
  title: string;
  questions: Question[];
  durationMin?: number;
  initialAnswers?: Record<string, string[]>;
  manifest: Manifest;
  settings: AppSettings;
  onBack: () => void;
  onDataChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

const TYPE_LABEL = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
};

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const QuizSessionPage: React.FC<Props> = ({
  mode,
  title,
  questions,
  durationMin = 60,
  initialAnswers,
  manifest,
  settings,
  onBack,
  onDataChanged,
  onToast,
}) => {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>(initialAnswers || {});
  const [submittedSet, setSubmittedSet] = useState<Set<string>>(
    () => (mode === 'review' ? new Set(questions.map((q) => q.id)) : new Set()),
  );
  const [flaggedSet, setFlaggedSet] = useState<Set<string>>(new Set());
  const [showSheet, setShowSheet] = useState(false);
  const [remainingSec, setRemainingSec] = useState(durationMin * 60);
  const [examResult, setExamResult] = useState<ExamHistoryRecord | null>(null);
  const [aiExplainMap, setAiExplainMap] = useState<Record<string, string>>({});
  const [confirmAiForQId, setConfirmAiForQId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [lawSheet, setLawSheet] = useState<{
    loading: boolean;
    lawTitle: string;
    articleNum: string;
    chapterPath?: string;
    articleText: string;
    prevArticle?: Article;
    nextArticle?: Article;
    error?: string;
  } | null>(null);
  const startedAtRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const isMockActive = mode === 'mock' && !examResult;
  const isReviewing = mode === 'review' || Boolean(examResult);
  const currentQ = questions[index];

  // Countdown timer for mock exam
  useEffect(() => {
    if (!isMockActive) return;
    const t = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(t);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [isMockActive]);

  const handleSubmitMock = async () => {
    if (examResult) return;
    const usedSec = Math.round((Date.now() - startedAtRef.current) / 1000);
    const graded = gradeExam(questions, answers);
    const record: ExamHistoryRecord = {
      title,
      startedAt: startedAtRef.current,
      finishedAt: Date.now(),
      durationSec: durationMin * 60,
      usedSec,
      score: graded.score,
      totalScore: graded.totalScore,
      correctCount: graded.correctCount,
      totalCount: graded.totalCount,
      categoryScores: graded.categoryScores,
      questions,
      userAnswers: answers,
    };
    const id = await db.examHistory.add(record);
    record.id = id;

    // Record wrong answers into wrong book
    for (const q of questions) {
      const ok = isAnswerCorrect(q, answers[q.id]);
      await recordAnswerResult(q, ok);
    }
    await onDataChanged();
    setSubmittedSet(new Set(questions.map((q) => q.id)));
    setExamResult(record);
    setShowSheet(false);
  };

  // Auto-submit when timer hits 0
  useEffect(() => {
    if (isMockActive && remainingSec === 0 && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      onToast('考试时间到，已自动交卷');
      handleSubmitMock();
    }
  });

  const handleSelectOption = async (key: string) => {
    if (!currentQ || isReviewing) return;
    if (mode !== 'mock' && submittedSet.has(currentQ.id)) return;

    if (currentQ.type === 'multiple') {
      const cur = answers[currentQ.id] || [];
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key].sort();
      setAnswers((prev) => ({ ...prev, [currentQ.id]: next }));
    } else {
      const nextAns = [key];
      setAnswers((prev) => ({ ...prev, [currentQ.id]: nextAns }));
      if (mode === 'practice' || mode === 'wrong') {
        setSubmittedSet((prev) => new Set(prev).add(currentQ.id));
        const ok = isAnswerCorrect(currentQ, nextAns);
        const status = await recordAnswerResult(currentQ, ok);
        await onDataChanged();
        if (status === 'removed') {
          onToast('已连续答对 2 次，自动移出错题本！');
        }
      }
    }
  };

  const confirmMultiplePractice = async () => {
    if (!currentQ) return;
    const sel = answers[currentQ.id] || [];
    if (sel.length === 0) {
      onToast('请至少选择一个选项');
      return;
    }
    setSubmittedSet((prev) => new Set(prev).add(currentQ.id));
    const ok = isAnswerCorrect(currentQ, sel);
    const status = await recordAnswerResult(currentQ, ok);
    await onDataChanged();
    if (status === 'removed') {
      onToast('已连续答对 2 次，自动移出错题本！');
    }
  };

  const toggleFlag = () => {
    if (!currentQ) return;
    setFlaggedSet((prev) => {
      const n = new Set(prev);
      if (n.has(currentQ.id)) n.delete(currentQ.id);
      else n.add(currentQ.id);
      return n;
    });
  };

  const [blockedLocally, setBlockedLocally] = useState<Set<string>>(new Set());

  const handleBlockCurrent = async () => {
    if (!currentQ) return;
    if (!window.confirm('屏蔽此题后，今后练习和模拟考将不再出现（可在「已屏蔽题目」中恢复）。确定屏蔽？')) return;
    await blockQuestion(currentQ);
    setBlockedLocally((prev) => new Set(prev).add(currentQ.id));
    await onDataChanged();
    onToast('已屏蔽该题，可在「已屏蔽题目」中恢复');
    if (index < questions.length - 1) {
      goToIndex(index + 1);
    } else if (index > 0) {
      goToIndex(index - 1);
    }
  };

  const handleAiExplain = async () => {
    if (!currentQ || aiLoading) return;
    setConfirmAiForQId(null);
    setAiLoading(true);
    try {
      const qid = currentQ.id;
      const txt = await explainWithAi(
        settings.llmConfig,
        `题干：${currentQ.stem}\n选项：${currentQ.options.map((o) => `${o.key}.${o.text}`).join(' ')}\n正确答案：${currentQ.answer.join('、')}\n法条出处：《${currentQ.lawTitle}》${currentQ.articleNum}\n请简洁说明为什么选此答案以及易错点。`,
      );
      setAiExplainMap((prev) => ({ ...prev, [qid]: txt }));
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'AI 解析失败');
    } finally {
      setAiLoading(false);
    }
  };

  const openInlineLawSheet = async (q: Question) => {
    setLawSheet({
      loading: true,
      lawTitle: q.lawTitle,
      articleNum: q.articleNum,
      articleText: q.originalText || '',
    });
    try {
      const doc = await loadLaw(q.lawId);
      const artIdx = doc.articles.findIndex((a) => a.id === q.articleId);
      if (artIdx < 0) {
        setLawSheet({
          loading: false,
          lawTitle: doc.shortTitle,
          articleNum: q.articleNum,
          articleText: q.originalText || '未找到对应条款原文',
        });
        return;
      }
      const art = doc.articles[artIdx];
      const pathParts = [art.part, art.subpart, art.chapter, art.section].filter(Boolean);
      setLawSheet({
        loading: false,
        lawTitle: doc.shortTitle,
        articleNum: art.numText,
        chapterPath: pathParts.join(' · ') || undefined,
        articleText: art.text,
        prevArticle: artIdx > 0 ? doc.articles[artIdx - 1] : undefined,
        nextArticle: artIdx < doc.articles.length - 1 ? doc.articles[artIdx + 1] : undefined,
      });
    } catch (e) {
      setLawSheet({
        loading: false,
        lawTitle: q.lawTitle,
        articleNum: q.articleNum,
        articleText: q.originalText || '',
        error: e instanceof Error ? e.message : '加载法条失败',
      });
    }
  };

  const goToIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(questions.length - 1, nextIdx));
    if (clamped === index) return;
    setIndex(clamped);
    setConfirmAiForQId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (showSheet || lawSheet || e.touches.length !== 1) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || showSheet || lawSheet || e.changedTouches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    const dir = detectHorizontalSwipe(dx, dy);
    if (dir === 'left') {
      if (index < questions.length - 1) goToIndex(index + 1);
      else onToast('已经是最后一题了');
    } else if (dir === 'right') {
      if (index > 0) goToIndex(index - 1);
      else onToast('已经是第一题了');
    }
  };

  const answeredCount = useMemo(
    () => questions.filter((q) => (answers[q.id] || []).length > 0).length,
    [questions, answers],
  );

  const [showingSummary, setShowingSummary] = useState(false);
  useEffect(() => {
    if (examResult) setShowingSummary(true);
  }, [examResult]);

  if (examResult && showingSummary) {
    const pct = examResult.totalScore > 0 ? Math.round((examResult.score / examResult.totalScore) * 100) : 0;
    return (
      <div className="min-h-screen pb-16" style={{ backgroundColor: 'var(--bg)' }}>
        <header
          className="safe-top sticky top-0 z-30 flex items-center gap-2 border-b px-3 py-2.5"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <button type="button" onClick={onBack} className="rounded-xl p-2" style={{ color: 'var(--text)' }}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>成绩报告</h1>
        </header>

        <main className="mx-auto max-w-lg px-4 pt-5 space-y-4">
          <div className="card rounded-3xl p-6 text-center space-y-2">
            <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>模拟竞赛得分</div>
            <div
              className="text-5xl font-black tracking-tight"
              style={{ color: pct >= 60 ? 'var(--success)' : 'var(--danger)' }}
            >
              {examResult.score}
              <span className="text-xl font-bold ml-1">分</span>
              <span className="block mt-1 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                满分 {examResult.totalScore} 分 · 计分规则：每题 2 分（多选错选/少选不得分）
              </span>
            </div>
            <div className="flex justify-center gap-4 pt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>答对 {examResult.correctCount}/{examResult.totalCount} 题</span>
              <span>正确率 {Math.round((examResult.correctCount / examResult.totalCount) * 100)}%</span>
              <span>用时 {Math.max(1, Math.round(examResult.usedSec / 60))} 分钟</span>
            </div>
          </div>

          <div className="card rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>各分类得分分析</h2>
            {examResult.categoryScores.map((cs) => {
              const meta = manifest.categories.find((c) => c.id === cs.category);
              const cpct = cs.total > 0 ? Math.round((cs.correct / cs.total) * 100) : 0;
              return (
                <div key={cs.category} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text)' }}>{meta?.name || cs.category}</span>
                    <span className="font-bold" style={{ color: cpct >= 60 ? 'var(--success)' : 'var(--danger)' }}>
                      {cs.correct}/{cs.total} ({cpct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-alt)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${cpct}%`,
                        backgroundColor: cpct >= 60 ? 'var(--success)' : 'var(--danger)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setIndex(0);
                setShowingSummary(false);
              }}
              className="rounded-xl py-3 text-sm font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              逐题复盘解析
            </button>
            <button
              type="button"
              onClick={onBack}
              className="card rounded-xl py-3 text-sm font-bold"
              style={{ color: 'var(--text)' }}
            >
              返回刷题中心
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!currentQ) {
    return (
      <div className="p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        暂无题目
        <button type="button" onClick={onBack} className="ml-2 underline" style={{ color: 'var(--primary)' }}>
          返回
        </button>
      </div>
    );
  }

  const curSel = answers[currentQ.id] || [];
  const isRevealed = isReviewing || submittedSet.has(currentQ.id);
  const isRight = isAnswerCorrect(currentQ, curSel);

  return (
    <div className="min-h-screen flex flex-col pb-24" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Header */}
      <header
        className="safe-top sticky top-0 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button type="button" onClick={onBack} className="rounded-xl p-2" style={{ color: 'var(--text)' }}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex flex-col items-center">
          <span className="max-w-[160px] truncate text-xs font-bold" style={{ color: 'var(--text)' }}>
            {title}
          </span>
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {index + 1} / {questions.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {isMockActive && (
            <span
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold"
              style={{
                backgroundColor: remainingSec < 300 ? 'var(--danger-bg)' : 'var(--primary-light)',
                color: remainingSec < 300 ? 'var(--danger)' : 'var(--primary)',
              }}
            >
              <Clock className="h-3.5 w-3.5" />
              {formatClock(remainingSec)}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowSheet(true)}
            className="rounded-xl p-2"
            style={{ color: 'var(--primary)' }}
            aria-label="答题卡"
          >
            <Grid2x2 className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Progress Line */}
      <div className="h-1 w-full" style={{ backgroundColor: 'var(--surface-alt)' }}>
        <div
          className="h-full transition-all"
          style={{
            width: `${((index + 1) / questions.length) * 100}%`,
            backgroundColor: 'var(--primary)',
          }}
        />
      </div>

      {/* Question Card */}
      <main
        className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 space-y-3.5"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              >
                {TYPE_LABEL[currentQ.type]}
              </span>
              {currentQ.isNew2026 && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--badge-new-bg)', color: 'var(--badge-new-text)' }}
                >
                  2026新修
                </span>
              )}
              {currentQ.questionTag === 'case' && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--badge-case-bg)', color: 'var(--badge-case-text)' }}
                >
                  实务案例
                </span>
              )}
              {currentQ.questionTag === 'principle' && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--badge-principle-bg)', color: 'var(--badge-principle-text)' }}
                >
                  核心原则
                </span>
              )}
              {currentQ.source !== 'builtin' && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                >
                  {currentQ.source === 'ai' ? 'AI出题' : '外部导入'}
                </span>
              )}
              {blockedLocally.has(currentQ.id) && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                >
                  已屏蔽
                </span>
              )}
            </div>
            <div className="flex items-center gap-0.5">
              {mode !== 'review' && !blockedLocally.has(currentQ.id) && (
                <button
                  type="button"
                  onClick={handleBlockCurrent}
                  className="rounded-lg p-1.5"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="屏蔽此题"
                  title="屏蔽此题"
                >
                  <EyeOff className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={toggleFlag}
                className="rounded-lg p-1.5"
                style={{ color: flaggedSet.has(currentQ.id) ? 'var(--warning)' : 'var(--text-muted)' }}
                aria-label="标记"
              >
                <Flag className={`h-4 w-4 ${flaggedSet.has(currentQ.id) ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          <p className="text-[15px] font-semibold leading-relaxed" style={{ color: 'var(--text)' }}>
            {currentQ.stem}
          </p>

          <div className="space-y-2 pt-1">
            {currentQ.options.map((opt) => {
              const selected = curSel.includes(opt.key);
              const isCorrectKey = currentQ.answer.includes(opt.key);
              let bg = 'var(--surface-alt)';
              let border = 'transparent';
              let fg = 'var(--text)';
              let badgeBg = 'var(--surface)';
              let badgeFg = 'var(--text-secondary)';

              if (isRevealed) {
                if (isCorrectKey) {
                  bg = 'var(--success-bg)';
                  border = 'var(--success)';
                  badgeBg = 'var(--success)';
                  badgeFg = '#FFFFFF';
                } else if (selected && !isCorrectKey) {
                  bg = 'var(--danger-bg)';
                  border = 'var(--danger)';
                  badgeBg = 'var(--danger)';
                  badgeFg = '#FFFFFF';
                }
              } else if (selected) {
                bg = 'var(--primary-light)';
                border = 'var(--primary)';
                badgeBg = 'var(--primary)';
                badgeFg = 'var(--primary-text)';
              }

              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectOption(opt.key)}
                  className="flex w-full items-start gap-3 rounded-xl border-2 px-3.5 py-3 text-left transition-all active:scale-[0.99]"
                  style={{ backgroundColor: bg, borderColor: border, color: fg }}
                >
                  <span
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                    style={{ backgroundColor: badgeBg, color: badgeFg }}
                  >
                    {opt.key}
                  </span>
                  <span className="flex-1 text-sm leading-relaxed">{opt.text}</span>
                </button>
              );
            })}
          </div>

          {currentQ.type === 'multiple' && !isRevealed && mode !== 'mock' && (
            <button
              type="button"
              onClick={confirmMultiplePractice}
              className="mt-2 w-full rounded-xl py-2.5 text-sm font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              确认提交本题答案
            </button>
          )}
        </div>

        {/* Explanation Panel */}
        {isRevealed && (
          <div className="card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: isRight ? 'var(--success)' : 'var(--danger)' }}>
                {isRight ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {isRight ? '回答正确' : `回答错误 · 正确答案：${currentQ.answer.join('、')}`}
              </div>
              {currentQ.lawId !== 'custom' && currentQ.articleId && (
                <button
                  type="button"
                  onClick={() => openInlineLawSheet(currentQ)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  查看原法条
                </button>
              )}
            </div>

            <p className="whitespace-pre-wrap text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {currentQ.explanation}
            </p>

            {aiExplainMap[currentQ.id] ? (
              <div
                className="rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap"
                style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text)' }}
              >
                <div className="mb-1 flex items-center gap-1 font-bold" style={{ color: 'var(--primary)' }}>
                  <Sparkles className="h-3.5 w-3.5" />
                  AI 深度解析
                </div>
                {aiExplainMap[currentQ.id]}
              </div>
            ) : confirmAiForQId === currentQ.id ? (
              <div
                className="rounded-xl border p-3 space-y-2 text-xs"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)' }}
              >
                <p style={{ color: 'var(--text)' }}>
                  确认调用 AI（<span className="font-semibold">{settings.llmConfig.model || '未配置'}</span>）解析本题？这将消耗一次 API 请求。
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAiForQId(null)}
                    className="rounded-lg px-3 py-1.5 font-semibold"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={handleAiExplain}
                    className="rounded-lg px-3 py-1.5 font-bold"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                  >
                    确认调用
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmAiForQId(currentQ.id)}
                disabled={aiLoading}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {aiLoading ? 'AI 思考中…' : 'AI 深度解析与易错点'}
              </button>
            )}
          </div>
        )}

        <p className="pb-2 text-center text-[10px]" style={{ color: 'var(--text-muted)' }}>
          左右滑动屏幕可快速切换上一题 / 下一题
        </p>
      </main>

      {/* Bottom Action Bar */}
      <footer
        className="fixed bottom-0 left-0 right-0 z-30 border-t safe-bottom"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-lg items-center gap-2.5 px-4 py-2.5">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => goToIndex(index - 1)}
            className="flex items-center justify-center rounded-xl px-3.5 py-2.5 text-xs font-bold disabled:opacity-40"
            style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text)' }}
          >
            <ChevronLeft className="h-4 w-4" />
            上一题
          </button>

          {isMockActive ? (
            <button
              type="button"
              onClick={handleSubmitMock}
              className="flex-1 rounded-xl py-2.5 text-sm font-bold"
              style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}
            >
              交卷（已答 {answeredCount}/{questions.length} 题）
            </button>
          ) : examResult ? (
            <button
              type="button"
              onClick={() => setShowingSummary(true)}
              className="flex-1 rounded-xl py-2.5 text-sm font-bold"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--primary)' }}
            >
              查看成绩单
            </button>
          ) : (
            <div className="flex-1" />
          )}

          <button
            type="button"
            disabled={index >= questions.length - 1}
            onClick={() => goToIndex(index + 1)}
            className="flex items-center justify-center rounded-xl px-3.5 py-2.5 text-xs font-bold disabled:opacity-40"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
          >
            下一题
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </footer>

      {/* Answer Sheet Modal */}
      {showSheet && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="flex-1 bg-black/45" onClick={() => setShowSheet(false)} />
          <div
            className="max-h-[75vh] flex flex-col rounded-t-3xl border-t safe-bottom"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border)' }}>
              <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                答题卡（已答 {answeredCount}/{questions.length}）
              </span>
              <button type="button" onClick={() => setShowSheet(false)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-6 gap-2.5">
              {questions.map((q, i) => {
                const hasAns = (answers[q.id] || []).length > 0;
                const rev = isReviewing || submittedSet.has(q.id);
                const ok = rev ? isAnswerCorrect(q, answers[q.id]) : false;
                let bg = 'var(--surface-alt)';
                let fg = 'var(--text-secondary)';
                if (rev) {
                  bg = ok ? 'var(--success-bg)' : 'var(--danger-bg)';
                  fg = ok ? 'var(--success)' : 'var(--danger)';
                } else if (hasAns) {
                  bg = 'var(--primary)';
                  fg = 'var(--primary-text)';
                }
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      goToIndex(i);
                      setShowSheet(false);
                    }}
                    className={`relative h-10 rounded-xl text-xs font-bold ${i === index ? 'ring-2 ring-offset-1 ring-[#0284C7]' : ''}`}
                    style={{ backgroundColor: bg, color: fg }}
                  >
                    {i + 1}
                    {flaggedSet.has(q.id) && (
                      <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-amber-500" />
                    )}
                  </button>
                );
              })}
            </div>
            {isMockActive && (
              <div className="p-4 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  onClick={handleSubmitMock}
                  className="w-full rounded-xl py-3 text-sm font-bold"
                  style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}
                >
                  确认交卷
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Original Statute Sheet (preserves quiz progress) */}
      {lawSheet && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="flex-1 bg-black/45" onClick={() => setLawSheet(null)} />
          <div
            className="max-h-[78vh] flex flex-col rounded-t-3xl border-t safe-bottom"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border)' }}>
              <div className="min-w-0 flex-1 pr-2">
                <div className="flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} />
                  <span className="truncate text-sm font-bold" style={{ color: 'var(--text)' }}>
                    《{lawSheet.lawTitle}》{lawSheet.articleNum}
                  </span>
                </div>
                {lawSheet.chapterPath && (
                  <p className="mt-0.5 truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {lawSheet.chapterPath}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(`《${lawSheet.lawTitle}》${lawSheet.articleNum}\n${lawSheet.articleText}`);
                      onToast('已复制法条原文');
                    } catch {
                      onToast('复制失败');
                    }
                  }}
                  className="rounded-lg p-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="复制原文"
                >
                  <Copy className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLawSheet(null)}
                  className="rounded-lg p-1.5"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label="关闭"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
              {lawSheet.loading ? (
                <div className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  正在读取原文…
                </div>
              ) : (
                <>
                  {lawSheet.error && (
                    <div
                      className="rounded-xl p-2.5 text-xs"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      {lawSheet.error}（已展示题目内附原文）
                    </div>
                  )}

                  {lawSheet.prevArticle && (
                    <div
                      className="rounded-xl p-3 text-xs leading-relaxed opacity-75"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                    >
                      <span className="mr-1.5 font-bold">{lawSheet.prevArticle.numText}</span>
                      {lawSheet.prevArticle.text}
                    </div>
                  )}

                  <div
                    className="rounded-xl border-2 p-3.5 reader-text"
                    style={{ backgroundColor: 'var(--primary-light)', borderColor: 'var(--primary)', color: 'var(--text)' }}
                  >
                    <span className="mr-2 font-bold" style={{ color: 'var(--primary)' }}>
                      {lawSheet.articleNum}
                    </span>
                    <HighlightedText text={lawSheet.articleText} enabled={settings.highlightKeywords} />
                  </div>

                  {lawSheet.nextArticle && (
                    <div
                      className="rounded-xl p-3 text-xs leading-relaxed opacity-75"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                    >
                      <span className="mr-1.5 font-bold">{lawSheet.nextArticle.numText}</span>
                      {lawSheet.nextArticle.text}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="border-t px-4 py-2.5" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                onClick={() => setLawSheet(null)}
                className="w-full rounded-xl py-2.5 text-xs font-bold"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
              >
                返回继续答题
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
