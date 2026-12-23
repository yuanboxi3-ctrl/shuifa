import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  EyeOff,
  History,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  AnsweredQuestionRecord,
  AppSettings,
  BlockedQuestionRecord,
  CategoryId,
  ExamHistoryRecord,
  Manifest,
  MockExamConfig,
  Question,
  WrongQuestionRecord,
} from '../types';
import { db, resetAnsweredRecords } from '../db/database';
import {
  computePoolStats,
  generateMockExam,
  pickPracticeQuestions,
  shuffle,
} from '../services/quizEngine';

interface Props {
  manifest: Manifest;
  builtinQuestions: Question[];
  customQuestions: Question[];
  wrongQuestions: WrongQuestionRecord[];
  blockedQuestions: BlockedQuestionRecord[];
  answeredMap: Record<string, AnsweredQuestionRecord>;
  examHistory: ExamHistoryRecord[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onStartQuiz: (mode: 'practice' | 'wrong' | 'mock', title: string, questions: Question[], durationMin?: number) => void;
  onReviewExam: (record: ExamHistoryRecord) => void;
  onOpenBlocked: () => void;
  onOpenAiLawGenerator: (lawId?: string) => void;
  onDataChanged: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const QuizHubPage: React.FC<Props> = ({
  manifest,
  builtinQuestions,
  customQuestions,
  wrongQuestions,
  blockedQuestions,
  answeredMap,
  examHistory,
  settings,
  onUpdateSettings,
  onStartQuiz,
  onReviewExam,
  onOpenBlocked,
  onOpenAiLawGenerator,
  onDataChanged,
  onToast,
}) => {
  const [selectedLawId, setSelectedLawId] = useState<string>('all');
  const [showMockCfg, setShowMockCfg] = useState(false);
  const [showExamHistory, setShowExamHistory] = useState(false);
  const [draftCfg, setDraftCfg] = useState<MockExamConfig>(settings.mockConfig);

  const blockedIds = useMemo(() => new Set(blockedQuestions.map((b) => b.questionId)), [blockedQuestions]);
  const activeBuiltin = useMemo(() => builtinQuestions.filter((q) => !blockedIds.has(q.id)), [builtinQuestions, blockedIds]);
  const activeCustom = useMemo(() => customQuestions.filter((q) => !blockedIds.has(q.id)), [customQuestions, blockedIds]);
  const allPool = useMemo(() => [...activeBuiltin, ...activeCustom], [activeBuiltin, activeCustom]);
  const overallStats = useMemo(() => computePoolStats(allPool, answeredMap), [allPool, answeredMap]);
  const new2026Pool = useMemo(() => activeBuiltin.filter((q) => q.isNew2026), [activeBuiltin]);
  const new2026Stats = useMemo(() => computePoolStats(new2026Pool, answeredMap), [new2026Pool, answeredMap]);
  const customStats = useMemo(() => computePoolStats(activeCustom, answeredMap), [activeCustom, answeredMap]);
  const totalMockCount = draftCfg.singleCount + draftCfg.multipleCount + draftCfg.judgeCount;
  const weightSum = Object.values(draftCfg.weights).reduce((a, b) => a + b, 0);

  const startPracticeByCategory = (catId: CategoryId | 'all' | '2026' | 'custom') => {
    let pool: Question[] = [];
    let title = '综合专项练习';
    let limit: number | undefined = 30;
    if (catId === 'all') {
      pool = allPool;
      title = '综合随机练习（30题）';
    } else if (catId === '2026') {
      pool = new2026Pool;
      title = '2026新修法规专项';
    } else if (catId === 'custom') {
      pool = activeCustom;
      title = '导入与AI题库';
      limit = undefined;
    } else {
      const catMeta = manifest.categories.find((c) => c.id === catId);
      pool = allPool.filter((q) => q.category === catId);
      title = `${catMeta?.name || catId}练习`;
    }
    if (pool.length === 0) {
      onToast('该分类暂无题目');
      return;
    }
    const { questions: qs, allCompleted } = pickPracticeQuestions(pool, answeredMap, limit);
    if (allCompleted) {
      onToast('本组题目已全部刷完，本次为全量复习');
    }
    onStartQuiz('practice', title, qs);
  };

  const startSingleLawPractice = () => {
    if (selectedLawId === 'all') {
      startPracticeByCategory('all');
      return;
    }
    const law = manifest.laws.find((l) => l.id === selectedLawId);
    const pool = activeBuiltin.filter((q) => q.lawId === selectedLawId);
    if (pool.length === 0) {
      onToast('该法规暂无题目');
      return;
    }
    const { questions: qs, allCompleted } = pickPracticeQuestions(pool, answeredMap);
    if (allCompleted) {
      onToast('该法规已全部刷完，本次为全量复习');
    }
    onStartQuiz('practice', `《${law?.shortTitle || ''}》专项`, qs);
  };

  const handleResetAll = async () => {
    if (overallStats.done === 0) {
      onToast('当前暂无刷题记录');
      return;
    }
    if (!window.confirm(`确定重置全部 ${overallStats.done} 道已刷记录吗？（不影响错题本和模拟考历史）`)) return;
    await resetAnsweredRecords();
    await onDataChanged();
    onToast('已重置全部刷题记录');
  };

  const handleResetCategory = async (label: string, pool: Question[], e: React.MouseEvent) => {
    e.stopPropagation();
    const ids = pool.map((q) => q.id);
    const doneCnt = ids.filter((id) => Boolean(answeredMap[id])).length;
    if (doneCnt === 0) return;
    if (!window.confirm(`确定重置「${label}」的 ${doneCnt} 道已刷记录吗？`)) return;
    await resetAnsweredRecords({ questionIds: ids });
    await onDataChanged();
    onToast(`已重置「${label}」刷题记录`);
  };

  const handleDeleteExam = async (rec: ExamHistoryRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!rec.id) return;
    if (!window.confirm(`确定删除这条模拟考记录（${rec.title}）吗？`)) return;
    await db.examHistory.delete(rec.id);
    await onDataChanged();
    onToast('已删除该条模拟考记录');
  };

  const startWrongBook = () => {
    if (wrongQuestions.length === 0) {
      onToast('太棒了！当前错题本为空');
      return;
    }
    const byId = new Map(allPool.map((q) => [q.id, q]));
    const qs = wrongQuestions
      .filter((w) => !blockedIds.has(w.questionId))
      .map((w) => byId.get(w.questionId) || w.snapshot)
      .filter((q): q is Question => Boolean(q));
    if (qs.length === 0) {
      onToast('未找到对应错题快照');
      return;
    }
    onStartQuiz('wrong', `错题本攻克（${qs.length}题）`, shuffle(qs));
  };

  const startMockExam = async () => {
    if (totalMockCount <= 0) {
      onToast('请至少设置 1 道题目');
      return;
    }
    await onUpdateSettings({ mockConfig: draftCfg });
    const qs = generateMockExam(allPool, draftCfg);
    if (qs.length === 0) {
      onToast('题库不足，无法组卷');
      return;
    }
    onStartQuiz('mock', `模拟竞赛（${qs.length}题）`, qs, draftCfg.durationMin);
  };

  const updateWeight = (cid: CategoryId, val: number) => {
    setDraftCfg((prev) => ({
      ...prev,
      weights: { ...prev.weights, [cid]: val },
    }));
  };

  return (
    <div className="mx-auto max-w-lg pb-24">
      {/* Header */}
      <header className="hero-header safe-top sticky top-0 z-30 px-4 pt-3.5 pb-3.5 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-[19px] font-extrabold tracking-wide">刷题与模拟竞赛</h1>
            <p className="mt-0.5 text-[11px] text-white/80">
              已刷 {overallStats.done} / {overallStats.total} 题 · 未刷 {overallStats.remaining}
              {overallStats.done > 0 ? ` · 正确率 ${overallStats.accuracy}%` : ''}
            </p>
          </div>
          {overallStats.done > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-white/20 bg-white/12 px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm active:bg-white/25"
            >
              <RotateCcw className="h-3 w-3" />
              重置记录
            </button>
          )}
        </div>
      </header>

      <div className="px-4 pt-3.5 space-y-3.5">
        {/* Mock Exam Hero Card */}
        <section className="card rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              >
                <Trophy className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>
                  全真模拟竞赛
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {draftCfg.durationMin} 分钟 · {totalMockCount} 题 · 满分 {totalMockCount * 2} 分
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowMockCfg((v) => !v)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              组卷
              {showMockCfg ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          </div>

          {showMockCfg && (
            <div className="space-y-3 rounded-xl p-3" style={{ backgroundColor: 'var(--surface-alt)' }}>
              <div className="grid grid-cols-4 gap-2 text-center">
                {[
                  { label: '单选', key: 'singleCount' as const, max: 60 },
                  { label: '多选', key: 'multipleCount' as const, max: 40 },
                  { label: '判断', key: 'judgeCount' as const, max: 40 },
                  { label: '分钟', key: 'durationMin' as const, max: 180 },
                ].map((f) => (
                  <label key={f.key} className="block">
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{f.label}</span>
                    <input
                      type="number"
                      min={0}
                      max={f.max}
                      value={draftCfg[f.key]}
                      onChange={(e) =>
                        setDraftCfg((prev) => ({
                          ...prev,
                          [f.key]: Math.max(0, Math.min(f.max, Number(e.target.value) || 0)),
                        }))
                      }
                      className="mt-0.5 w-full rounded-lg border py-1 text-center text-xs font-bold outline-none"
                      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-semibold">分类抽题权重</span>
                  <span>合计：{weightSum}</span>
                </div>
                {manifest.categories.map((cat) => (
                  <div key={cat.id} className="flex items-center gap-2 text-[11px]">
                    <span className="w-16 shrink-0" style={{ color: 'var(--text-secondary)' }}>{cat.shortName}</span>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={draftCfg.weights[cat.id]}
                      onChange={(e) => updateWeight(cat.id, Number(e.target.value))}
                      className="flex-1 accent-[#0A4D7C]"
                    />
                    <span className="w-9 text-right font-semibold" style={{ color: 'var(--primary)' }}>
                      {weightSum > 0 ? `${Math.round((draftCfg.weights[cat.id] / weightSum) * 100)}%` : '0%'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={startMockExam}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold shadow-sm transition-opacity active:opacity-85"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
          >
            <Play className="h-4 w-4 fill-current" />
            开始模拟考试
          </button>
        </section>

        {/* Wrong Questions + 2026 New + Imported */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={startWrongBook}
            className="card rounded-2xl p-3.5 text-left active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <AlertCircle className="h-5 w-5" style={{ color: 'var(--danger)' }} />
              <span className="text-lg font-extrabold" style={{ color: 'var(--danger)' }}>
                {wrongQuestions.length}
              </span>
            </div>
            <p className="mt-2 text-sm font-bold" style={{ color: 'var(--text)' }}>错题本攻克</p>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>连对 2 次自动移出</p>
          </button>

          <button
            type="button"
            onClick={() => startPracticeByCategory('2026')}
            className="card rounded-2xl p-3.5 text-left active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <Sparkles className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              <span className="text-lg font-extrabold" style={{ color: 'var(--accent)' }}>
                {new2026Stats.remaining}
              </span>
            </div>
            <p className="mt-2 text-sm font-bold" style={{ color: 'var(--text)' }}>2026新修专项</p>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              已刷 {new2026Stats.done} · 未刷 {new2026Stats.remaining}
            </p>
          </button>
        </div>

        {/* AI Custom Generator & Blocked Questions Bar */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenAiLawGenerator(selectedLawId !== 'all' ? selectedLawId : undefined)}
            className="card flex items-center gap-2.5 rounded-2xl p-3.5 text-left active:scale-[0.985]"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--badge-case-bg)', color: 'var(--badge-case-text)' }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold" style={{ color: 'var(--text)' }}>AI 定制出题</div>
              <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>指定法规/题量/要求</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenBlocked}
            className="card flex items-center gap-2.5 rounded-2xl p-3.5 text-left active:scale-[0.985]"
          >
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
            >
              <EyeOff className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-bold" style={{ color: 'var(--text)' }}>已屏蔽题目</div>
              <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {blockedQuestions.length} 道 · 可恢复
              </div>
            </div>
          </button>
        </div>

        {/* Single Law Quick Practice */}
        <section className="card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4" style={{ color: 'var(--primary)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>按单部法规刷题</h2>
          </div>
          <div className="flex gap-2">
            <select
              value={selectedLawId}
              onChange={(e) => setSelectedLawId(e.target.value)}
              className="flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs font-medium outline-none"
              style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              <option value="all">全部法规综合随机</option>
              {manifest.laws.map((l) => {
                const lawQs = activeBuiltin.filter((q) => q.lawId === l.id);
                const lawDone = lawQs.filter((q) => Boolean(answeredMap[q.id])).length;
                return (
                  <option key={l.id} value={l.id}>
                    {l.shortTitle} [权重{l.weight}]（已刷 {lawDone}/{lawQs.length}）{l.isNew2026 ? ' [2026新]' : ''}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={startSingleLawPractice}
              className="shrink-0 rounded-xl px-4 py-2 text-xs font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              开刷
            </button>
          </div>
        </section>

        {/* Category Practice Grid */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>分类专项练习</h2>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>优先推送未刷题目</span>
          </div>
          <div className="space-y-2">
            {manifest.categories.map((cat) => {
              const pool = allPool.filter((q) => q.category === cat.id);
              const st = computePoolStats(pool, answeredMap);
              const pct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
              return (
                <div
                  key={cat.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => startPracticeByCategory(cat.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') startPracticeByCategory(cat.id);
                  }}
                  className="card cursor-pointer rounded-2xl px-4 py-3 text-left transition-transform active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>{cat.name}</span>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>权重 {cat.defaultWeight}%</span>
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        已刷 <span className="font-semibold" style={{ color: 'var(--primary)' }}>{st.done}</span> · 未刷{' '}
                        <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>{st.remaining}</span> · 共 {st.total} 题
                        {st.done > 0 ? ` · 正确率 ${st.accuracy}%` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {st.done > 0 && (
                        <button
                          type="button"
                          onClick={(e) => handleResetCategory(cat.name, pool, e)}
                          className="rounded-lg px-2 py-1 text-[10px] font-semibold"
                          style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                        >
                          重置
                        </button>
                      )}
                      <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-alt)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: pct === 100 ? 'var(--success)' : 'var(--primary)' }}
                    />
                  </div>
                </div>
              );
            })}
            {customQuestions.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => startPracticeByCategory('custom')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') startPracticeByCategory('custom');
                }}
                className="card cursor-pointer rounded-2xl px-4 py-3 text-left transition-transform active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold" style={{ color: 'var(--accent)' }}>外部导入与 AI 题库</div>
                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      已刷 {customStats.done} · 未刷 {customStats.remaining} · 共 {customStats.total} 题
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {customStats.done > 0 && (
                      <button
                        type="button"
                        onClick={(e) => handleResetCategory('外部导入与 AI 题库', customQuestions, e)}
                        className="rounded-lg px-2 py-1 text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                      >
                        重置
                      </button>
                    )}
                    <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  </div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-alt)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${customStats.total > 0 ? Math.round((customStats.done / customStats.total) * 100) : 0}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Recent Mock Exams (Collapsible) */}
        {examHistory.length > 0 && (
          <section className="card overflow-hidden rounded-2xl">
            <button
              type="button"
              onClick={() => setShowExamHistory((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <History className="h-4 w-4 shrink-0" style={{ color: 'var(--primary)' }} />
                <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                  最近模拟考记录（{examHistory.length}）
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!showExamHistory && (
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    上次 {examHistory[0].score}分 · 对{examHistory[0].correctCount}/{examHistory[0].totalCount}题
                  </span>
                )}
                {showExamHistory ? (
                  <ChevronUp className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                )}
              </div>
            </button>
            {showExamHistory && (
              <div className="divide-y border-t px-4" style={{ borderColor: 'var(--border)' }}>
                {examHistory.slice(0, 10).map((rec) => {
                  const pct = rec.totalScore > 0 ? Math.round((rec.score / rec.totalScore) * 100) : 0;
                  const d = new Date(rec.finishedAt);
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => onReviewExam(rec)}
                      className="flex w-full items-center justify-between gap-2 py-3 text-left"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold" style={{ color: 'var(--text)' }}>{rec.title}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {d.toLocaleDateString('zh-CN')} · 答对 {rec.correctCount}/{rec.totalCount} 题 · 用时 {Math.max(1, Math.round(rec.usedSec / 60))} 分钟
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className="text-sm font-extrabold"
                          style={{ color: pct >= 60 ? 'var(--success)' : 'var(--danger)' }}
                        >
                          {rec.score}分
                          <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                            /{rec.totalScore}分
                          </span>
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handleDeleteExam(rec, e)}
                          className="rounded-lg p-1"
                          style={{ color: 'var(--text-muted)' }}
                          aria-label="删除记录"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </span>
                        <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
