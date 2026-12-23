import React, { useState } from 'react';
import { Check, Plus, Sparkles, X } from 'lucide-react';
import type { AppSettings, Manifest, Question, QuestionType } from '../types';
import { loadLaw } from '../services/dataLoader';
import { db } from '../db/database';
import { generateAiQuestionsForLaw } from '../services/llmService';

interface Props {
  manifest: Manifest;
  initialLawId?: string;
  settings: AppSettings;
  onClose: () => void;
  onDataChanged: () => Promise<void>;
  onStartPractice: (title: string, qs: Question[]) => void;
  onToast: (msg: string) => void;
}

const DEFAULT_PROMPT =
  '覆盖该法总则的核心原则/制度，并结合水利执法与工程管理实际案例出题。多选题干扰项须与题干高度相关、具有混淆性，严禁凑无关选项；题干须自洽独立可答，禁止出现“前款/本条第一款”等悬空指代。';

const TYPE_ITEMS: Array<{ id: QuestionType; label: string }> = [
  { id: 'single', label: '单选' },
  { id: 'multiple', label: '多选' },
  { id: 'judge', label: '判断' },
];

export const AiLawGeneratorModal: React.FC<Props> = ({
  manifest,
  initialLawId,
  settings,
  onClose,
  onDataChanged,
  onStartPractice,
  onToast,
}) => {
  const [lawId, setLawId] = useState(initialLawId || manifest.laws[0]?.id || 'shuifa');
  const [count, setCount] = useState(5);
  const [types, setTypes] = useState<QuestionType[]>(['single', 'multiple', 'judge']);
  const [requirement, setRequirement] = useState(DEFAULT_PROMPT);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Question[]>([]);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  const selectedLaw = manifest.laws.find((l) => l.id === lawId);

  const toggleType = (t: QuestionType) => {
    setTypes((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev; // Keep at least 1
        return prev.filter((x) => x !== t);
      }
      return [...prev, t];
    });
  };

  const handleRunGenerate = async () => {
    setConfirming(false);
    setError(null);
    setLoading(true);
    try {
      const doc = await loadLaw(lawId);
      const qs = await generateAiQuestionsForLaw(settings.llmConfig, doc, {
        count,
        types,
        customRequirement: requirement,
      });
      setResults(qs);
      setAddedIds(new Set());
      onToast(`AI 已生成 ${qs.length} 道题目，请挑选添加到题库`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 出题失败');
    } finally {
      setLoading(false);
    }
  };

  const handleAddSingle = async (q: Question) => {
    if (addedIds.has(q.id)) return;
    await db.customQuestions.put(q);
    await onDataChanged();
    setAddedIds((prev) => new Set(prev).add(q.id));
    onToast('已将该题添加到题库');
  };

  const handleAddAll = async () => {
    if (results.length === 0) return;
    await db.customQuestions.bulkPut(results);
    await onDataChanged();
    setAddedIds(new Set(results.map((q) => q.id)));
    onToast(`已将全部 ${results.length} 道题添加到题库`);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div className="flex-1 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div
        className="anim-sheet-up flex max-h-[88vh] flex-col rounded-t-3xl border-t safe-bottom"
        style={{ backgroundColor: 'var(--surface-solid)', borderColor: 'var(--border)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                AI 法规专项定制出题
              </h2>
              <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                模型：{settings.llmConfig.model || '未配置'} · 生成后可逐题挑选入库
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5" style={{ color: 'var(--text-muted)' }}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Config form */}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                目标法规
              </label>
              <select
                value={lawId}
                onChange={(e) => {
                  setLawId(e.target.value);
                  setConfirming(false);
                }}
                className="w-full rounded-xl border px-3 py-2.5 text-xs font-medium outline-none"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {manifest.laws.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.shortTitle}（权重 {l.weight}{l.isNew2026 ? ' · 2026新修' : ''}）
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  出题数量（1-10）
                </label>
                <div className="flex items-center gap-1.5">
                  {[3, 5, 8, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCount(n)}
                      className="flex-1 rounded-lg py-1.5 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: count === n ? 'var(--primary)' : 'var(--surface-alt)',
                        color: count === n ? 'var(--primary-text)' : 'var(--text-secondary)',
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  包含题型
                </label>
                <div className="flex items-center gap-1.5">
                  {TYPE_ITEMS.map((ti) => {
                    const active = types.includes(ti.id);
                    return (
                      <button
                        key={ti.id}
                        type="button"
                        onClick={() => toggleType(ti.id)}
                        className="flex-1 rounded-lg py-1.5 text-xs font-bold transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--primary-light)' : 'var(--surface-alt)',
                          color: active ? 'var(--primary)' : 'var(--text-muted)',
                          border: `1px solid ${active ? 'var(--primary)' : 'transparent'}`,
                        }}
                      >
                        {ti.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                自定义出题要求
              </label>
              <textarea
                rows={3}
                value={requirement}
                onChange={(e) => setRequirement(e.target.value)}
                className="w-full rounded-xl border p-3 text-xs leading-relaxed outline-none"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)', color: 'var(--text)' }}
              />
            </div>

            {error && (
              <div
                className="rounded-xl p-3 text-xs"
                style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
              >
                {error}
              </div>
            )}

            {loading ? (
              <div
                className="rounded-2xl p-4 text-center text-xs font-medium"
                style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
              >
                正在调用 AI 依据《{selectedLaw?.shortTitle}》命制 {count} 道题，请稍候…
              </div>
            ) : confirming ? (
              <div
                className="rounded-2xl border p-3.5 space-y-2.5 text-xs"
                style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--primary)' }}
              >
                <p style={{ color: 'var(--text)' }}>
                  确认调用 <span className="font-bold">{settings.llmConfig.model || '未配置'}</span> 为《{selectedLaw?.shortTitle}》生成 <span className="font-bold">{count}</span> 道题？（将消耗一次 API 请求）
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="flex-1 rounded-xl py-2 font-semibold"
                    style={{ backgroundColor: 'var(--surface-solid)', color: 'var(--text-secondary)' }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleRunGenerate}
                    className="flex-1 rounded-xl py-2 font-bold"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                  >
                    确认调用
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold shadow-sm transition-transform active:scale-[0.99]"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
              >
                <Sparkles className="h-4 w-4" />
                {results.length > 0 ? `重新生成 ${count} 道题` : `生成 ${count} 道题目`}
              </button>
            )}
          </div>

          {/* Generated Results */}
          {results.length > 0 && (
            <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                  生成结果（{results.length} 题 · 已入库 {addedIds.size}）
                </span>
                <button
                  type="button"
                  onClick={handleAddAll}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-bold"
                  style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                >
                  全部添加到题库
                </button>
              </div>

              {results.map((q, idx) => {
                const isAdded = addedIds.has(q.id);
                return (
                  <div
                    key={q.id}
                    className="rounded-2xl border p-3.5 text-xs space-y-2"
                    style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-alt)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                        >
                          {q.type === 'multiple' ? '多选' : q.type === 'judge' ? '判断' : '单选'}
                        </span>
                        {q.questionTag === 'case' && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--badge-case-bg)', color: 'var(--badge-case-text)' }}
                          >
                            实务案例
                          </span>
                        )}
                        {q.questionTag === 'principle' && (
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--badge-principle-bg)', color: 'var(--badge-principle-text)' }}
                          >
                            核心原则
                          </span>
                        )}
                        {q.articleNum && (
                          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {q.articleNum}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddSingle(q)}
                        disabled={isAdded}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[10.5px] font-bold transition-colors"
                        style={{
                          backgroundColor: isAdded ? 'var(--success-bg)' : 'var(--primary)',
                          color: isAdded ? 'var(--success)' : 'var(--primary-text)',
                        }}
                      >
                        {isAdded ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                        {isAdded ? '已加入' : '添加到题库'}
                      </button>
                    </div>

                    <p className="font-bold leading-relaxed" style={{ color: 'var(--text)' }}>
                      {idx + 1}. {q.stem}
                    </p>
                    <div className="space-y-0.5">
                      {q.options.map((o) => (
                        <p key={o.key} style={{ color: 'var(--text-secondary)' }}>
                          {o.key}. {o.text}
                        </p>
                      ))}
                    </div>
                    <p className="font-semibold" style={{ color: 'var(--success)' }}>
                      答案：{q.answer.join('、')}
                    </p>
                    <p className="leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      {q.explanation}
                    </p>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  const qs = [...results];
                  onClose();
                  onStartPractice(`AI定制·${selectedLaw?.shortTitle || ''}`, qs);
                }}
                className="w-full rounded-xl py-2.5 text-xs font-bold"
                style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}
              >
                直接练习这 {results.length} 道题
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
