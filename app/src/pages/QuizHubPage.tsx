import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  AppSettings,
  CategoryId,
  ExamHistoryRecord,
  Manifest,
  MockExamConfig,
  Question,
  WrongQuestionRecord,
} from '../types';
import { generateMockExam, shuffle } from '../services/quizEngine';

interface Props {
  manifest: Manifest;
  builtinQuestions: Question[];
  customQuestions: Question[];
  wrongQuestions: WrongQuestionRecord[];
  examHistory: ExamHistoryRecord[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onStartQuiz: (mode: 'practice' | 'wrong' | 'mock', title: string, questions: Question[], durationMin?: number) => void;
  onReviewExam: (record: ExamHistoryRecord) => void;
  onToast: (msg: string) => void;
}

export const QuizHubPage: React.FC<Props> = ({
  manifest,
  builtinQuestions,
  customQuestions,
  wrongQuestions,
  examHistory,
  settings,
  onUpdateSettings,
  onStartQuiz,
  onReviewExam,
  onToast,
}) => {
  const [selectedLawId, setSelectedLawId] = useState<string>('all');
  const [showMockCfg, setShowMockCfg] = useState(false);
  const [draftCfg, setDraftCfg] = useState<MockExamConfig>(settings.mockConfig);

  const allPool = useMemo(() => [...builtinQuestions, ...customQuestions], [builtinQuestions, customQuestions]);
  const totalMockCount = draftCfg.singleCount + draftCfg.multipleCount + draftCfg.judgeCount;
  const weightSum = Object.values(draftCfg.weights).reduce((a, b) => a + b, 0);

  const startPracticeByCategory = (catId: CategoryId | 'all' | '2026' | 'custom') => {
    let qs: Question[] = [];
    let title = '综合专项练习';
    if (catId === 'all') {
      qs = shuffle(allPool).slice(0, 30);
      title = '综合随机练习（30题）';
    } else if (catId === '2026') {
      qs = shuffle(builtinQuestions.filter((q) => q.isNew2026)).slice(0, 30);
      title = '2026新修法规专项';
    } else if (catId === 'custom') {
      qs = shuffle(customQuestions);
      title = '导入与AI题库';
    } else {
      const catMeta = manifest.categories.find((c) => c.id === catId);
      qs = shuffle(allPool.filter((q) => q.category === catId)).slice(0, 30);
      title = `${catMeta?.name || catId}练习`;
    }
    if (qs.length === 0) {
      onToast('该分类暂无题目');
      return;
    }
    onStartQuiz('practice', title, qs);
  };

  const startSingleLawPractice = () => {
    if (selectedLawId === 'all') {
      startPracticeByCategory('all');
      return;
    }
    const law = manifest.laws.find((l) => l.id === selectedLawId);
    const qs = shuffle(builtinQuestions.filter((q) => q.lawId === selectedLawId));
    if (qs.length === 0) {
      onToast('该法规暂无题目');
      return;
    }
    onStartQuiz('practice', `《${law?.shortTitle || ''}》专项`, qs);
  };

  const startWrongBook = () => {
    if (wrongQuestions.length === 0) {
      onToast('太棒了！当前错题本为空');
      return;
    }
    const byId = new Map(allPool.map((q) => [q.id, q]));
    const qs = wrongQuestions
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
      <header
        className="safe-top sticky top-0 z-30 border-b px-4 pt-3 pb-3"
        style={{ background: 'linear-gradient(135deg, #0E5A8A 0%, #0284C7 100%)', color: '#FFFFFF', borderColor: 'transparent' }}
      >
        <h1 className="text-lg font-bold">刷题与模拟竞赛</h1>
        <p className="text-[11px] opacity-85">
          内置 {builtinQuestions.length} 题（100%原文溯源） · 外部/AI 题 {customQuestions.length} 题
        </p>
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
                  {draftCfg.durationMin} 分钟 · {totalMockCount} 题（单{draftCfg.singleCount}/多{draftCfg.multipleCount}/判{draftCfg.judgeCount}）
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
                      max={60}
                      value={draftCfg.weights[cat.id]}
                      onChange={(e) => updateWeight(cat.id, Number(e.target.value))}
                      className="flex-1 accent-[#0E5A8A]"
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
                {builtinQuestions.filter((q) => q.isNew2026).length}
              </span>
            </div>
            <p className="mt-2 text-sm font-bold" style={{ color: 'var(--text)' }}>2026新修专项</p>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>新水法/生态环境法典等</p>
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
              {manifest.laws.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.shortTitle}（{l.questionCount}题）{l.isNew2026 ? ' [2026新]' : ''}
                </option>
              ))}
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
          <h2 className="px-1 text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>分类专项练习</h2>
          <div className="space-y-2">
            {manifest.categories.map((cat) => {
              const cnt = allPool.filter((q) => q.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => startPracticeByCategory(cat.id)}
                  className="card flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left active:scale-[0.99]"
                >
                  <div>
                    <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>{cat.name}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {cnt} 题 · 默认权重 {cat.defaultWeight}%
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                </button>
              );
            })}
            {customQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => startPracticeByCategory('custom')}
                className="card flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left active:scale-[0.99]"
              >
                <div>
                  <div className="text-sm font-bold" style={{ color: 'var(--accent)' }}>外部导入与 AI 题库</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {customQuestions.length} 道专属题目
                  </div>
                </div>
                <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
              </button>
            )}
          </div>
        </section>

        {/* Recent Mock Exams */}
        {examHistory.length > 0 && (
          <section className="space-y-2">
            <h2 className="px-1 text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>最近模拟考记录</h2>
            <div className="space-y-2">
              {examHistory.slice(0, 5).map((rec) => {
                const pct = rec.totalScore > 0 ? Math.round((rec.score / rec.totalScore) * 100) : 0;
                const d = new Date(rec.finishedAt);
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => onReviewExam(rec)}
                    className="card flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left"
                  >
                    <div>
                      <div className="text-sm font-bold" style={{ color: 'var(--text)' }}>{rec.title}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {d.toLocaleDateString('zh-CN')} · 答对 {rec.correctCount}/{rec.totalCount} · 用时 {Math.max(1, Math.round(rec.usedSec / 60))} 分钟
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-base font-extrabold"
                        style={{ color: pct >= 60 ? 'var(--success)' : 'var(--danger)' }}
                      >
                        {rec.score}/{rec.totalScore}
                      </span>
                      <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
