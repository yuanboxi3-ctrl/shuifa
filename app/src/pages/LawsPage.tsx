import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FilePlus2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CategoryId,
  CustomDocRecord,
  Manifest,
  ReadProgressRecord,
  SearchResult,
} from '../types';
import { searchAllStatutes } from '../services/dataLoader';
import { parseCustomDocFile } from '../services/importExport';
import { db } from '../db/database';
import { HighlightedText } from '../components/HighlightedText';

interface Props {
  manifest: Manifest;
  progressMap: Record<string, ReadProgressRecord>;
  customDocs: CustomDocRecord[];
  onRefreshCustomDocs: () => Promise<void>;
  onOpenLaw: (lawId: string, articleId?: string) => void;
  onOpenCustomDoc: (doc: CustomDocRecord, sectionId?: string) => void;
  onToast: (msg: string) => void;
}

export const LawsPage: React.FC<Props> = ({
  manifest,
  progressMap,
  customDocs,
  onRefreshCustomDocs,
  onOpenLaw,
  onOpenCustomDoc,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState<CategoryId | 'all'>('all');
  const [only2026, setOnly2026] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchAllStatutes(q, customDocs, {
          category: activeCat,
          only2026,
          limit: 80,
        });
        if (!cancelled) {
          setResults(res);
          setSearching(false);
        }
      } catch (e) {
        if (!cancelled) {
          setSearching(false);
          onToast(e instanceof Error ? e.message : '检索失败');
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, activeCat, only2026, customDocs, onToast]);

  const filteredLaws = useMemo(() => {
    return manifest.laws.filter((law) => {
      if (activeCat !== 'all' && law.category !== activeCat) return false;
      if (only2026 && !law.isNew2026) return false;
      return true;
    });
  }, [manifest.laws, activeCat, only2026]);

  const new2026Count = useMemo(
    () => manifest.laws.filter((l) => l.isNew2026).length,
    [manifest.laws],
  );

  const handleImportDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const doc = await parseCustomDocFile(file);
      await db.customDocs.put(doc);
      await onRefreshCustomDocs();
      onToast(`已导入《${doc.title}》（${doc.sections.length}节）`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导入补充资料失败');
    }
  };

  const handleDeleteCustomDoc = async (doc: CustomDocRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    await db.customDocs.delete(doc.id);
    await onRefreshCustomDocs();
    onToast(`已移除《${doc.title}》`);
  };

  return (
    <div className="mx-auto max-w-lg pb-24">
      {/* Header Banner */}
      <header
        className="safe-top sticky top-0 z-30 border-b px-4 pt-3 pb-3"
        style={{
          background: 'linear-gradient(135deg, #0E5A8A 0%, #0284C7 100%)',
          borderColor: 'transparent',
          color: '#FFFFFF',
        }}
      >
        <div className="flex items-center justify-between mb-2.5">
          <div>
            <h1 className="text-lg font-bold tracking-wide">水法通</h1>
            <p className="text-[11px] opacity-85">
              {manifest.totalLaws} 部法规 · {manifest.totalArticles.toLocaleString()} 条原文 · 离线秒搜
            </p>
          </div>
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm">
            水利依法行政
          </span>
        </div>

        {/* Search Bar */}
        <div className="relative flex items-center rounded-xl bg-white/95 px-3 py-2 shadow-sm">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索法条关键词、期限、罚款、主管机关..."
            className="ml-2 w-full bg-transparent text-sm text-slate-800 placeholder-slate-400 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="ml-1 rounded-full p-0.5 text-slate-400 hover:text-slate-600"
              aria-label="清空搜索"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Category Filter Pills */}
      <div
        className="sticky top-[116px] z-20 flex items-center gap-2 overflow-x-auto no-scrollbar border-b px-4 py-2.5"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setActiveCat('all')}
          className="shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors"
          style={{
            backgroundColor: activeCat === 'all' ? 'var(--primary)' : 'var(--surface)',
            color: activeCat === 'all' ? 'var(--primary-text)' : 'var(--text-secondary)',
            border: `1px solid ${activeCat === 'all' ? 'var(--primary)' : 'var(--border)'}`,
          }}
        >
          全部 ({manifest.totalLaws})
        </button>
        {manifest.categories.map((cat) => {
          const isAct = activeCat === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCat(cat.id)}
              className="shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors"
              style={{
                backgroundColor: isAct ? 'var(--primary)' : 'var(--surface)',
                color: isAct ? 'var(--primary-text)' : 'var(--text-secondary)',
                border: `1px solid ${isAct ? 'var(--primary)' : 'var(--border)'}`,
              }}
            >
              {cat.shortName}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setOnly2026((v) => !v)}
          className="shrink-0 flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: only2026 ? '#0369A1' : 'var(--badge-new-bg)',
            color: only2026 ? '#FFFFFF' : 'var(--badge-new-text)',
            border: '1px solid transparent',
          }}
        >
          <Sparkles className="h-3 w-3" />
          2026新修 ({new2026Count})
        </button>
      </div>

      {/* Content */}
      <div className="px-4 pt-3 space-y-2.5">
        {query.trim() ? (
          <>
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
              <span>{searching ? '正在检索全库…' : `找到 ${results.length}${results.length >= 80 ? '+' : ''} 条相关法条`}</span>
              {activeCat !== 'all' || only2026 ? (
                <button
                  type="button"
                  onClick={() => {
                    setActiveCat('all');
                    setOnly2026(false);
                  }}
                  style={{ color: 'var(--primary)' }}
                >
                  清除筛选
                </button>
              ) : null}
            </div>
            {!searching && results.length === 0 && (
              <div
                className="card rounded-2xl p-8 text-center text-sm"
                style={{ color: 'var(--text-muted)' }}
              >
                未找到包含“{query}”的法条，请尝试更简短的关键词
              </div>
            )}
            {results.map((r, i) => (
              <button
                key={`${r.lawId}-${r.articleId}-${i}`}
                type="button"
                onClick={() => {
                  if (r.isCustomDoc) {
                    const doc = customDocs.find((d) => d.id === r.lawId);
                    if (doc) onOpenCustomDoc(doc, r.articleId);
                  } else {
                    onOpenLaw(r.lawId, r.articleId);
                  }
                }}
                className="card block w-full rounded-2xl p-3.5 text-left transition-transform active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate text-xs font-bold" style={{ color: 'var(--primary)' }}>
                      《{r.lawTitle}》
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                    >
                      {r.numText}
                    </span>
                    {r.isNew2026 && (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ backgroundColor: 'var(--badge-new-bg)', color: 'var(--badge-new-text)' }}
                      >
                        2026新修
                      </span>
                    )}
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                </div>
                <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  <HighlightedText text={r.snippet} enabled={false} query={query} />
                </p>
              </button>
            ))}
          </>
        ) : (
          <>
            {/* Law List */}
            {filteredLaws.map((law) => {
              const prog = progressMap[law.id];
              const pct =
                prog && law.articleCount > 0
                  ? Math.min(100, Math.round(((prog.lastArticleIndex + 1) / law.articleCount) * 100))
                  : 0;
              return (
                <button
                  key={law.id}
                  type="button"
                  onClick={() => onOpenLaw(law.id, prog?.lastArticleId)}
                  className="card block w-full rounded-2xl p-3.5 text-left transition-transform active:scale-[0.99]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-[15px] font-bold leading-snug" style={{ color: 'var(--text)' }}>
                          {law.shortTitle}
                        </h3>
                        {law.isNew2026 && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--badge-new-bg)', color: 'var(--badge-new-text)' }}
                          >
                            2026新修
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{law.articleCount} 条</span>
                        <span>{(law.charCount / 1000).toFixed(1)}k 字</span>
                        <span>题库 {law.questionCount}</span>
                        {law.revisionDate && <span>{law.revisionDate}</span>}
                      </div>
                    </div>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  </div>
                  {pct > 0 && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-alt)' }}>
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: 'var(--primary)' }}
                        />
                      </div>
                      <span className="shrink-0 text-[10px] font-medium" style={{ color: 'var(--primary)' }}>
                        已读至 {prog?.lastArticleNum} ({pct}%)
                      </span>
                    </div>
                  )}
                </button>
              );
            })}

            {/* Custom Imported Docs (for 45th syllabus item) */}
            {activeCat === 'all' && !only2026 && (
              <div className="pt-2 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                    补充学习资料（大纲第45项预留）
                  </h2>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    导入 TXT/MD
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".txt,.md"
                    className="hidden"
                    onChange={handleImportDoc}
                  />
                </div>

                {customDocs.length === 0 ? (
                  <div
                    className="rounded-2xl border border-dashed p-4 text-xs leading-relaxed"
                    style={{ borderColor: 'var(--border)', color: 'var(--text-muted)', backgroundColor: 'var(--surface)' }}
                  >
                    {manifest.missingSyllabusNote}
                  </div>
                ) : (
                  customDocs.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenCustomDoc(doc)}
                      className="card flex w-full items-center justify-between rounded-2xl p-3.5 text-left"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold" style={{ color: 'var(--text)' }}>
                          {doc.title}
                        </div>
                        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {doc.sections.length} 节 · {(doc.charCount / 1000).toFixed(1)}k 字 · 本地导入
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handleDeleteCustomDoc(doc, e)}
                          className="rounded-lg p-1.5"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </span>
                        <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
