import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  List,
  NotebookPen,
  Plus,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Article,
  FontSizeMode,
  LawDocument,
  LineHeightMode,
  Question,
  ThemeMode,
} from '../types';
import { loadLaw } from '../services/dataLoader';
import { db } from '../db/database';
import { explainWithAi, generateAiQuestions } from '../services/llmService';
import { HighlightedText } from '../components/HighlightedText';

interface Props {
  lawId: string;
  initialArticleId?: string;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onBack: () => void;
  onToast: (msg: string) => void;
  onStartAiQuestions?: (qs: Question[]) => void;
  onOpenAiLawGenerator?: (lawId: string) => void;
  onDataChanged?: () => Promise<void>;
}

const FONT_OPTIONS: Array<{ id: FontSizeMode; label: string }> = [
  { id: 'sm', label: '小' },
  { id: 'md', label: '标准' },
  { id: 'lg', label: '大' },
  { id: 'xl', label: '超大' },
];

const LH_OPTIONS: Array<{ id: LineHeightMode; label: string }> = [
  { id: 'compact', label: '紧凑' },
  { id: 'normal', label: '适中' },
  { id: 'relaxed', label: '宽松' },
];

const THEME_OPTIONS: Array<{ id: ThemeMode; label: string; bg: string; fg: string }> = [
  { id: 'light', label: '日间清蓝', bg: '#F4F8FB', fg: '#0E5A8A' },
  { id: 'sepia', label: '护眼米纸', bg: '#F6F0E2', fg: '#78350F' },
  { id: 'dark', label: '夜间深色', bg: '#0F172A', fg: '#38BDF8' },
];

export const LawReaderPage: React.FC<Props> = ({
  lawId,
  initialArticleId,
  settings,
  onUpdateSettings,
  onBack,
  onToast,
  onStartAiQuestions,
  onOpenAiLawGenerator,
  onDataChanged,
}) => {
  const [law, setLaw] = useState<LawDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [showToc, setShowToc] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [flashId, setFlashId] = useState<string | null>(null);
  const [bookmarkedSet, setBookmarkedSet] = useState<Set<string>>(new Set());
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [editingNote, setEditingNote] = useState<{ article: Article; text: string } | null>(null);

  // Pagination / windowing for huge codes (民法典 1260 / 生态环境法典 1242)
  const [renderLimit, setRenderLimit] = useState(120);

  // AI modal state (caches both tabs until modal is closed, and requires explicit confirmation before calling API)
  const [aiModal, setAiModal] = useState<{
    article: Article;
    mode: 'explain' | 'questions';
    explainLoading: boolean;
    explainText?: string;
    explainError?: string;
    questionsLoading: boolean;
    questions?: Question[];
    questionsError?: string;
  } | null>(null);

  const [addedAiIds, setAddedAiIds] = useState<Set<string>>(new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      loadLaw(lawId),
      db.bookmarks.where('lawId').equals(lawId).toArray(),
      db.notes.where('lawId').equals(lawId).toArray(),
    ])
      .then(([doc, bms, nts]) => {
        if (cancelled) return;
        setLaw(doc);
        setBookmarkedSet(new Set(bms.map((b) => b.articleId)));
        const nm: Record<string, string> = {};
        nts.forEach((n) => {
          nm[n.articleId] = n.content;
        });
        setNotesMap(nm);
        if (initialArticleId) {
          const idx = doc.articles.findIndex((a) => a.id === initialArticleId);
          if (idx >= 0) {
            setRenderLimit(Math.max(120, idx + 40));
          }
        } else {
          setRenderLimit(120);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoading(false);
          onToast(err instanceof Error ? err.message : '加载法规失败');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lawId, initialArticleId, onToast]);

  // Scroll to target article once loaded
  useEffect(() => {
    if (!law || !initialArticleId) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`art-${initialArticleId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'center' });
        setFlashId(initialArticleId);
        window.setTimeout(() => setFlashId(null), 2200);
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [law, initialArticleId]);

  const jumpToArticle = (articleId: string) => {
    if (!law) return;
    const idx = law.articles.findIndex((a) => a.id === articleId);
    if (idx < 0) return;
    if (idx + 20 > renderLimit) {
      setRenderLimit(idx + 50);
    }
    setShowToc(false);
    window.setTimeout(() => {
      const el = document.getElementById(`art-${articleId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setFlashId(articleId);
        window.setTimeout(() => setFlashId(null), 2200);
      }
    }, 60);
  };

  const toggleBookmark = async (art: Article) => {
    if (!law) return;
    const exists = bookmarkedSet.has(art.id);
    if (exists) {
      await db.bookmarks.where('[lawId+articleId]').equals([law.id, art.id]).delete();
      const next = new Set(bookmarkedSet);
      next.delete(art.id);
      setBookmarkedSet(next);
      onToast('已取消收藏');
    } else {
      await db.bookmarks.put({
        lawId: law.id,
        lawTitle: law.shortTitle,
        articleId: art.id,
        articleNum: art.numText,
        excerpt: art.text.replace(/\n+/g, ' ').slice(0, 90),
        createdAt: Date.now(),
      });
      const next = new Set(bookmarkedSet);
      next.add(art.id);
      setBookmarkedSet(next);
      onToast('已收藏该法条');
    }
  };

  const handleSaveNote = async () => {
    if (!law || !editingNote) return;
    const content = editingNote.text.trim();
    if (!content) {
      await db.notes.where('[lawId+articleId]').equals([law.id, editingNote.article.id]).delete();
      const next = { ...notesMap };
      delete next[editingNote.article.id];
      setNotesMap(next);
      onToast('已清空笔记');
    } else {
      await db.notes.put({
        lawId: law.id,
        lawTitle: law.shortTitle,
        articleId: editingNote.article.id,
        articleNum: editingNote.article.numText,
        content,
        updatedAt: Date.now(),
      });
      setNotesMap({ ...notesMap, [editingNote.article.id]: content });
      onToast('笔记已保存');
    }
    setEditingNote(null);
  };

  const handleCopy = async (art: Article) => {
    if (!law) return;
    const txt = `《${law.shortTitle}》${art.numText}\n${art.text}`;
    try {
      await navigator.clipboard.writeText(txt);
      onToast('已复制法条全文');
    } catch {
      onToast('复制失败，请长按手动选择');
    }
  };

  const openAiModal = (art: Article) => {
    setAiModal({
      article: art,
      mode: 'explain',
      explainLoading: false,
      questionsLoading: false,
    });
  };

  const runAiExplain = async (art: Article) => {
    if (!law) return;
    setAiModal((prev) =>
      prev && prev.article.id === art.id
        ? { ...prev, mode: 'explain', explainLoading: true, explainError: undefined }
        : prev,
    );
    try {
      const explainText = await explainWithAi(
        settings.llmConfig,
        `请解析以下法条：《${law.shortTitle}》${art.numText}\n${art.text}`,
      );
      setAiModal((prev) =>
        prev && prev.article.id === art.id
          ? { ...prev, explainLoading: false, explainText, explainError: undefined }
          : prev,
      );
    } catch (e) {
      setAiModal((prev) =>
        prev && prev.article.id === art.id
          ? {
              ...prev,
              explainLoading: false,
              explainError: e instanceof Error ? e.message : 'AI 请求失败',
            }
          : prev,
      );
    }
  };

  const runAiGenerate = async (art: Article) => {
    if (!law) return;
    setAiModal((prev) =>
      prev && prev.article.id === art.id
        ? { ...prev, mode: 'questions', questionsLoading: true, questionsError: undefined }
        : prev,
    );
    try {
      const qs = await generateAiQuestions(
        settings.llmConfig,
        law.id,
        law.shortTitle,
        law.category,
        art.id,
        art.numText,
        art.text,
      );
      setAiModal((prev) =>
        prev && prev.article.id === art.id
          ? { ...prev, questionsLoading: false, questions: qs, questionsError: undefined }
          : prev,
      );
    } catch (e) {
      setAiModal((prev) =>
        prev && prev.article.id === art.id
          ? {
              ...prev,
              questionsLoading: false,
              questionsError: e instanceof Error ? e.message : 'AI 出题失败',
            }
          : prev,
      );
    }
  };

  const saveSingleAiQuestion = async (q: Question) => {
    if (addedAiIds.has(q.id)) return;
    await db.customQuestions.put(q);
    if (onDataChanged) await onDataChanged();
    setAddedAiIds((prev) => new Set(prev).add(q.id));
    onToast('已将该题添加到题库');
  };

  const saveAiQuestionsToBank = async (qs: Question[]) => {
    await db.customQuestions.bulkPut(qs);
    if (onDataChanged) await onDataChanged();
    setAddedAiIds((prev) => {
      const n = new Set(prev);
      qs.forEach((q) => n.add(q.id));
      return n;
    });
    onToast(`已保存 ${qs.length} 道 AI 题至本地题库`);
  };

  const visibleArticles = useMemo(() => {
    if (!law) return [];
    return law.articles.slice(0, renderLimit);
  }, [law, renderLimit]);

  return (
    <div ref={containerRef} className="min-h-screen pb-16" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Top Bar */}
      <header
        className="safe-top sticky top-0 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl p-2 active:opacity-70"
          style={{ color: 'var(--text)' }}
          aria-label="返回"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate text-[15px] font-bold" style={{ color: 'var(--text)' }}>
            {law?.shortTitle || '加载中…'}
          </h1>
          {law && (
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              共 {law.articleCount} 条{law.isNew2026 ? ' · 2026新修' : ''}
            </p>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {onOpenAiLawGenerator && law && (
            <button
              type="button"
              onClick={() => onOpenAiLawGenerator(law.id)}
              className="rounded-xl p-2 active:opacity-70"
              style={{ color: 'var(--primary)' }}
              aria-label="AI 整部法规出题"
              title="AI 整部法规出题"
            >
              <Sparkles className="h-[19px] w-[19px]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowToc(true)}
            className="rounded-xl p-2 active:opacity-70"
            style={{ color: 'var(--primary)' }}
            aria-label="目录"
          >
            <List className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="rounded-xl p-2 active:opacity-70"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="阅读设置"
          >
            <Type className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Keyword Highlight Legend */}
      {settings.highlightKeywords && law && (
        <div
          className="flex flex-wrap items-center gap-2 px-4 py-2 text-[10px] border-b"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-alt)' }}
        >
          <span style={{ color: 'var(--text-muted)' }}>考点自动着色：</span>
          <span className="hl-deadline">期限/罚款/比例</span>
          <span className="hl-modality">应当/不得/罚则</span>
          <span className="hl-authority">主管机关</span>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          正在加载法条…
        </div>
      ) : law ? (
        <main className="mx-auto max-w-lg px-4 pt-4 space-y-3">
          {/* Title & Revision Note */}
          <div className="card rounded-2xl p-4">
            <h2 className="text-center text-lg font-bold leading-snug" style={{ color: 'var(--text)' }}>
              {law.title}
            </h2>
            {law.note && (
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {law.note}
              </p>
            )}
          </div>

          {/* Preamble (宪法 序言 / 党章 总纲 / 廉洁自律准则 前导段) */}
          {law.preamble.length > 0 && (
            <div className="card rounded-2xl p-4 space-y-2">
              {law.preamble.map((para, i) => (
                <p
                  key={i}
                  className={`reader-text ${i === 0 && (para.replace(/\s+/g, '') === '序言' || para.replace(/\s+/g, '') === '总纲') ? 'text-center font-bold' : ''}`}
                  style={{ color: 'var(--text)' }}
                >
                  {para}
                </p>
              ))}
            </div>
          )}

          {/* Articles */}
          {visibleArticles.map((art, idx) => {
            const prev = idx > 0 ? visibleArticles[idx - 1] : null;
            const showPart = art.part && art.part !== prev?.part;
            const showSubpart = art.subpart && art.subpart !== prev?.subpart;
            const showChapter = art.chapter && art.chapter !== prev?.chapter;
            const showSection = art.section && art.section !== prev?.section;
            const isBm = bookmarkedSet.has(art.id);
            const noteText = notesMap[art.id];
            const isFlashing = flashId === art.id;

            return (
              <React.Fragment key={art.id}>
                {showPart && (
                  <div className="pt-4 pb-1 text-center text-base font-bold" style={{ color: 'var(--primary)' }}>
                    {art.part}
                  </div>
                )}
                {showSubpart && (
                  <div className="pt-2 pb-1 text-center text-sm font-bold" style={{ color: 'var(--primary)' }}>
                    {art.subpart}
                  </div>
                )}
                {showChapter && (
                  <div className="pt-3 pb-1 text-center text-[15px] font-bold" style={{ color: 'var(--text)' }}>
                    {art.chapter}
                  </div>
                )}
                {showSection && (
                  <div className="pt-1 pb-0.5 text-center text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {art.section}
                  </div>
                )}

                <article
                  id={`art-${art.id}`}
                  className={`card rounded-2xl p-4 transition-all ${isFlashing ? 'article-flash' : ''}`}
                >
                  <div className="reader-text" style={{ color: 'var(--text)' }}>
                    <span className="mr-2 font-bold" style={{ color: 'var(--primary)' }}>
                      {art.numText}
                    </span>
                    <HighlightedText text={art.text} enabled={settings.highlightKeywords} />
                  </div>

                  {noteText && (
                    <div
                      className="mt-3 rounded-xl px-3 py-2 text-xs leading-relaxed"
                      style={{ backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    >
                      <span className="font-bold">笔记：</span>
                      {noteText}
                    </div>
                  )}

                  <div
                    className="mt-3 flex items-center justify-end gap-1 border-t pt-2"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleBookmark(art)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                      style={{ color: isBm ? 'var(--warning)' : 'var(--text-muted)' }}
                    >
                      {isBm ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                      {isBm ? '已收藏' : '收藏'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingNote({ article: art, text: noteText || '' })}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                      style={{ color: noteText ? 'var(--primary)' : 'var(--text-muted)' }}
                    >
                      <NotebookPen className="h-3.5 w-3.5" />
                      笔记
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(art)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制
                    </button>
                    <button
                      type="button"
                      onClick={() => openAiModal(art)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      AI精解
                    </button>
                  </div>
                </article>
              </React.Fragment>
            );
          })}

          {renderLimit < law.articles.length && (
            <button
              type="button"
              onClick={() => setRenderLimit((n) => n + 150)}
              className="card w-full rounded-2xl py-3 text-center text-sm font-semibold"
              style={{ color: 'var(--primary)' }}
            >
              加载更多法条（已显示 {renderLimit} / {law.articles.length}）
            </button>
          )}
        </main>
      ) : null}

      {/* TOC Drawer */}
      {showToc && law && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex-1 bg-black/40" onClick={() => setShowToc(false)} />
          <div
            className="flex h-full w-4/5 max-w-xs flex-col shadow-2xl safe-top safe-bottom"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border)' }}>
              <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                目录跳转（{law.toc.length}）
              </span>
              <button type="button" onClick={() => setShowToc(false)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
              {law.toc.length === 0 ? (
                <div className="p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                  本法规无分章节目录，请按条号浏览。
                </div>
              ) : (
                law.toc.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => jumpToArticle(entry.articleId)}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-[13px] hover:opacity-80 ${
                      entry.level === 'part'
                        ? 'font-bold'
                        : entry.level === 'subpart' || entry.level === 'chapter'
                          ? 'pl-5 font-semibold'
                          : 'pl-8 font-normal'
                    }`}
                    style={{
                      color: entry.level === 'part' ? 'var(--primary)' : 'var(--text)',
                    }}
                  >
                    {entry.title}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reading Settings Sheet */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="flex-1 bg-black/40" onClick={() => setShowSettings(false)} />
          <div
            className="rounded-t-3xl border-t p-5 safe-bottom space-y-4"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>阅读外观设置</span>
              <button type="button" onClick={() => setShowSettings(false)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>主题模式</p>
              <div className="grid grid-cols-3 gap-2">
                {THEME_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: t.id })}
                    className="rounded-xl border-2 py-2.5 text-xs font-bold"
                    style={{
                      backgroundColor: t.bg,
                      color: t.fg,
                      borderColor: settings.theme === t.id ? 'var(--primary)' : 'var(--border)',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>字号大小</p>
              <div className="grid grid-cols-4 gap-2">
                {FONT_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdateSettings({ fontSize: f.id })}
                    className="rounded-xl py-2 text-xs font-semibold"
                    style={{
                      backgroundColor: settings.fontSize === f.id ? 'var(--primary)' : 'var(--surface-alt)',
                      color: settings.fontSize === f.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>行距</p>
              <div className="grid grid-cols-3 gap-2">
                {LH_OPTIONS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onUpdateSettings({ lineHeight: l.id })}
                    className="rounded-xl py-2 text-xs font-semibold"
                    style={{
                      backgroundColor: settings.lineHeight === l.id ? 'var(--primary)' : 'var(--surface-alt)',
                      color: settings.lineHeight === l.id ? 'var(--primary-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                高亮期限 / 罚款 / 应当不得 / 主管机关
              </span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ highlightKeywords: !settings.highlightKeywords })}
                className="rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: settings.highlightKeywords ? 'var(--primary)' : 'var(--surface-alt)',
                  color: settings.highlightKeywords ? 'var(--primary-text)' : 'var(--text-muted)',
                }}
              >
                {settings.highlightKeywords ? '已开启' : '已关闭'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Note Editor Modal */}
      {editingNote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="card w-full max-w-sm rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                {editingNote.article.numText} 学习笔记
              </h3>
              <button type="button" onClick={() => setEditingNote(null)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <textarea
              rows={5}
              value={editingNote.text}
              onChange={(e) => setEditingNote({ ...editingNote, text: e.target.value })}
              placeholder="记录易混淆点、口诀或执法实务要点…"
              className="w-full rounded-xl border p-3 text-sm outline-none"
              style={{
                backgroundColor: 'var(--surface-alt)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNote(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveNote}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AI Assistant Modal */}
      {aiModal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="flex-1 bg-black/45" onClick={() => setAiModal(null)} />
          <div
            className="max-h-[82vh] flex flex-col rounded-t-3xl border-t safe-bottom"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4" style={{ color: 'var(--primary)' }} />
                <span className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                  AI 助手 · {aiModal.article.numText}
                </span>
              </div>
              <button type="button" onClick={() => setAiModal(null)} style={{ color: 'var(--text-muted)' }}>
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2 px-4 pt-3">
              <button
                type="button"
                onClick={() =>
                  setAiModal((prev) => (prev ? { ...prev, mode: 'explain' } : null))
                }
                className="flex-1 rounded-xl py-2 text-xs font-semibold"
                style={{
                  backgroundColor: aiModal.mode === 'explain' ? 'var(--primary)' : 'var(--surface-alt)',
                  color: aiModal.mode === 'explain' ? 'var(--primary-text)' : 'var(--text-secondary)',
                }}
              >
                考点精解与案例{aiModal.explainText ? ' ✓' : ''}
              </button>
              <button
                type="button"
                onClick={() =>
                  setAiModal((prev) => (prev ? { ...prev, mode: 'questions' } : null))
                }
                className="flex-1 rounded-xl py-2 text-xs font-semibold"
                style={{
                  backgroundColor: aiModal.mode === 'questions' ? 'var(--primary)' : 'var(--surface-alt)',
                  color: aiModal.mode === 'questions' ? 'var(--primary-text)' : 'var(--text-secondary)',
                }}
              >
                现场命制 2 道题{aiModal.questions ? ' ✓' : ''}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 text-sm leading-relaxed">
              {aiModal.mode === 'explain' ? (
                aiModal.explainLoading ? (
                  <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    正在调用大模型生成解析，请稍候…
                  </div>
                ) : aiModal.explainText ? (
                  <div className="space-y-3">
                    <div className="whitespace-pre-wrap text-[13px]" style={{ color: 'var(--text)' }}>
                      {aiModal.explainText}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm('确定重新调用 AI 生成考点精解吗？（将消耗一次 API 请求）')) {
                            runAiExplain(aiModal.article);
                          }
                        }}
                        className="rounded-lg px-2.5 py-1 text-[11px] font-medium"
                        style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                      >
                        重新生成
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 py-4">
                    {aiModal.explainError && (
                      <div
                        className="rounded-xl p-3 text-xs"
                        style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                      >
                        {aiModal.explainError}
                      </div>
                    )}
                    <div
                      className="rounded-2xl border p-4 text-center space-y-2"
                      style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)' }}
                    >
                      <p className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                        《{law?.shortTitle}》{aiModal.article.numText} · 考点精解
                      </p>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        点击下方按钮后才会调用 AI（{settings.llmConfig.model || '未配置'}），生成后在关闭本窗口前切换标签页不会重复扣费。
                      </p>
                      <button
                        type="button"
                        onClick={() => runAiExplain(aiModal.article)}
                        className="mt-1 inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold"
                        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        确认调用 AI 生成解析
                      </button>
                    </div>
                  </div>
                )
              ) : aiModal.questionsLoading ? (
                <div className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  正在调用大模型命制题目，请稍候…
                </div>
              ) : aiModal.questions ? (
                <div className="space-y-3">
                  {aiModal.questions.map((q, i) => {
                    const isAdded = addedAiIds.has(q.id);
                    return (
                      <div
                        key={q.id}
                        className="rounded-xl border p-3 text-xs space-y-1.5"
                        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-alt)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                          >
                            {q.type === 'multiple' ? '多选' : q.type === 'judge' ? '判断' : '单选'}
                          </span>
                          <button
                            type="button"
                            disabled={isAdded}
                            onClick={() => saveSingleAiQuestion(q)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-bold"
                            style={{
                              backgroundColor: isAdded ? 'var(--success-bg)' : 'var(--primary)',
                              color: isAdded ? 'var(--success)' : 'var(--primary-text)',
                            }}
                          >
                            {isAdded ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {isAdded ? '已加入' : '添加到题库'}
                          </button>
                        </div>
                        <p className="font-bold" style={{ color: 'var(--text)' }}>
                          {i + 1}. {q.stem}
                        </p>
                        {q.options.map((o) => (
                          <p key={o.key} style={{ color: 'var(--text-secondary)' }}>
                            {o.key}. {o.text}
                          </p>
                        ))}
                        <p className="pt-1 font-semibold" style={{ color: 'var(--success)' }}>
                          答案：{q.answer.join('、')}
                        </p>
                        <p style={{ color: 'var(--text-muted)' }}>{q.explanation}</p>
                      </div>
                    );
                  })}
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => saveAiQuestionsToBank(aiModal.questions!)}
                      className="flex-1 rounded-xl py-2.5 text-xs font-bold"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--primary)' }}
                    >
                      全部添加到题库
                    </button>
                    {onStartAiQuestions && (
                      <button
                        type="button"
                        onClick={async () => {
                          await saveAiQuestionsToBank(aiModal.questions!);
                          setAiModal(null);
                          onStartAiQuestions(aiModal.questions!);
                        }}
                        className="flex-1 rounded-xl py-2.5 text-xs font-bold"
                        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                      >
                        保存并立即练习
                      </button>
                    )}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('确定重新调用 AI 命制 2 道题吗？（将消耗一次 API 请求）')) {
                          runAiGenerate(aiModal.article);
                        }
                      }}
                      className="rounded-lg px-2.5 py-1 text-[11px] font-medium"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                    >
                      重新出题
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 py-4">
                  {aiModal.questionsError && (
                    <div
                      className="rounded-xl p-3 text-xs"
                      style={{ backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
                    >
                      {aiModal.questionsError}
                    </div>
                  )}
                  <div
                    className="rounded-2xl border p-4 text-center space-y-2"
                    style={{ backgroundColor: 'var(--surface-alt)', borderColor: 'var(--border)' }}
                  >
                    <p className="text-xs font-bold" style={{ color: 'var(--text)' }}>
                      《{law?.shortTitle}》{aiModal.article.numText} · AI 现场出题
                    </p>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      点击下方按钮后才会调用 AI（{settings.llmConfig.model || '未配置'}）命制 2 道竞赛题，生成后在关闭本窗口前切换标签页不会重复扣费。
                    </p>
                    <button
                      type="button"
                      onClick={() => runAiGenerate(aiModal.article)}
                      className="mt-1 inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold"
                      style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      确认调用 AI 命制 2 道题
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
