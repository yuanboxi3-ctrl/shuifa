import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  CategoryId,
  ClozeTag,
  Flashcard,
  FlashcardReviewRecord,
  Manifest,
  RatingChoice,
} from '../types';
import { db } from '../db/database';
import { formatIntervalHint, scheduleNextReview } from '../services/sm2';

interface Props {
  manifest: Manifest;
  flashcards: Flashcard[];
  reviewMap: Record<string, FlashcardReviewRecord>;
  onReviewUpdated: (rec: FlashcardReviewRecord) => void;
  onOpenLaw: (lawId: string, articleId: string) => void;
  onToast: (msg: string) => void;
}

const TAG_META: Record<ClozeTag, { label: string; bg: string; fg: string }> = {
  fine: { label: '罚款/比例', bg: 'var(--hl-deadline-bg)', fg: 'var(--hl-deadline-text)' },
  deadline: { label: '法定期限', bg: 'var(--hl-deadline-bg)', fg: 'var(--hl-deadline-text)' },
  authority: { label: '主管机关', bg: 'var(--hl-authority-bg)', fg: 'var(--hl-authority-text)' },
  modality: { label: '强制要求', bg: 'var(--hl-modality-bg)', fg: 'var(--hl-modality-text)' },
};

export const MemorizePage: React.FC<Props> = ({
  manifest,
  flashcards,
  reviewMap,
  onReviewUpdated,
  onOpenLaw,
  onToast,
}) => {
  const [filterCat, setFilterCat] = useState<CategoryId | 'all' | '2026' | 'due'>('due');
  const [filterLawId, setFilterLawId] = useState<string>('all');
  const [cursor, setCursor] = useState(0);
  const [revealedSpans, setRevealedSpans] = useState<Set<number>>(new Set());

  const now = Date.now();

  const dueCount = useMemo(
    () => flashcards.filter((fc) => {
      const r = reviewMap[fc.id];
      return !r || r.nextReviewAt <= now;
    }).length,
    [flashcards, reviewMap, now],
  );

  const deck = useMemo(() => {
    let list = flashcards;
    if (filterLawId !== 'all') {
      list = list.filter((fc) => fc.lawId === filterLawId);
    } else if (filterCat === 'due') {
      list = list.filter((fc) => {
        const r = reviewMap[fc.id];
        return !r || r.nextReviewAt <= now;
      });
    } else if (filterCat === '2026') {
      list = list.filter((fc) => fc.isNew2026);
    } else if (filterCat !== 'all') {
      list = list.filter((fc) => fc.category === filterCat);
    }
    return list;
  }, [flashcards, filterCat, filterLawId, reviewMap, now]);

  const card = deck.length > 0 ? deck[cursor % deck.length] : null;
  const allRevealed = card ? card.spans.every((_, idx) => revealedSpans.has(idx)) : false;

  const resetReveal = () => setRevealedSpans(new Set());

  const handleToggleSpan = (idx: number) => {
    setRevealedSpans((prev) => {
      const n = new Set(prev);
      if (n.has(idx)) n.delete(idx);
      else n.add(idx);
      return n;
    });
  };

  const handleToggleAll = () => {
    if (!card) return;
    if (allRevealed) {
      setRevealedSpans(new Set());
    } else {
      setRevealedSpans(new Set(card.spans.map((_, i) => i)));
    }
  };

  const handleRate = async (rating: RatingChoice) => {
    if (!card) return;
    const prev = reviewMap[card.id];
    const nextRec = scheduleNextReview(prev, card.id, card.lawId, card.category, rating);
    await db.flashcardReviews.put(nextRec);
    onReviewUpdated(nextRec);
    resetReveal();
    if (filterCat === 'due' && rating !== 'again') {
      // Deck shrinks automatically when reviewed; keep cursor bounded
      setCursor((c) => (deck.length > 1 ? c % (deck.length - 1) : 0));
    } else {
      setCursor((c) => c + 1);
    }
    if (rating === 'good') {
      onToast(`已排期 ${nextRec.intervalDays} 天后复习`);
    }
  };

  const renderClozeText = (fc: Flashcard) => {
    const nodes: React.ReactNode[] = [];
    let pos = 0;
    fc.spans.forEach((sp, idx) => {
      if (sp.start > pos) {
        nodes.push(<React.Fragment key={`p-${idx}`}>{fc.text.slice(pos, sp.start)}</React.Fragment>);
      }
      const isRev = revealedSpans.has(idx);
      nodes.push(
        <button
          key={`s-${idx}`}
          type="button"
          onClick={() => handleToggleSpan(idx)}
          className="mx-0.5 inline-flex items-center rounded-lg border px-2 py-0.5 align-baseline text-[15px] font-bold transition-all active:scale-95"
          style={{
            backgroundColor: isRev ? 'var(--primary-light)' : 'var(--cloze-bg)',
            borderColor: isRev ? 'var(--primary)' : 'var(--cloze-border)',
            color: isRev ? 'var(--primary)' : 'var(--text-muted)',
          }}
        >
          {isRev ? sp.answer : '点击揭晓'}
        </button>,
      );
      pos = sp.end;
    });
    if (pos < fc.text.length) {
      nodes.push(<React.Fragment key="tail">{fc.text.slice(pos)}</React.Fragment>);
    }
    return nodes;
  };

  const masteredCount = useMemo(
    () => Object.values(reviewMap).filter((r) => r.intervalDays >= 3).length,
    [reviewMap],
  );

  return (
    <div className="mx-auto max-w-lg pb-24">
      {/* Header */}
      <header
        className="safe-top sticky top-0 z-30 border-b px-4 pt-3 pb-3"
        style={{ background: 'linear-gradient(135deg, #0E5A8A 0%, #0284C7 100%)', color: '#FFFFFF', borderColor: 'transparent' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold">考点挖空背诵</h1>
            <p className="text-[11px] opacity-85">
              今日待复习 {dueCount} 张 · 已巩固 {masteredCount} 张
            </p>
          </div>
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium">
            SM-2 间隔记忆
          </span>
        </div>
      </header>

      {/* Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-4 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            setFilterLawId('all');
            setFilterCat('due');
            setCursor(0);
            resetReveal();
          }}
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
          style={{
            backgroundColor: filterLawId === 'all' && filterCat === 'due' ? 'var(--primary)' : 'var(--surface)',
            color: filterLawId === 'all' && filterCat === 'due' ? 'var(--primary-text)' : 'var(--text-secondary)',
            border: `1px solid ${filterLawId === 'all' && filterCat === 'due' ? 'var(--primary)' : 'var(--border)'}`,
          }}
        >
          待复习 ({dueCount})
        </button>
        <button
          type="button"
          onClick={() => {
            setFilterLawId('all');
            setFilterCat('2026');
            setCursor(0);
            resetReveal();
          }}
          className="shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold"
          style={{
            backgroundColor: filterLawId === 'all' && filterCat === '2026' ? '#0369A1' : 'var(--badge-new-bg)',
            color: filterLawId === 'all' && filterCat === '2026' ? '#FFFFFF' : 'var(--badge-new-text)',
          }}
        >
          <Sparkles className="h-3 w-3" />
          2026新修
        </button>
        {manifest.categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setFilterLawId('all');
              setFilterCat(cat.id);
              setCursor(0);
              resetReveal();
            }}
            className="shrink-0 rounded-full px-3 py-1 text-xs font-medium"
            style={{
              backgroundColor: filterLawId === 'all' && filterCat === cat.id ? 'var(--primary)' : 'var(--surface)',
              color: filterLawId === 'all' && filterCat === cat.id ? 'var(--primary-text)' : 'var(--text-secondary)',
              border: `1px solid ${filterLawId === 'all' && filterCat === cat.id ? 'var(--primary)' : 'var(--border)'}`,
            }}
          >
            {cat.shortName}
          </button>
        ))}
      </div>

      {/* Single law selector */}
      <div className="px-4 pb-3">
        <select
          value={filterLawId}
          onChange={(e) => {
            setFilterLawId(e.target.value);
            setCursor(0);
            resetReveal();
          }}
          className="w-full rounded-xl border px-3 py-2 text-xs font-medium outline-none"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <option value="all">按上述分类标签浏览全部卡片</option>
          {manifest.laws.map((l) => (
            <option key={l.id} value={l.id}>
              仅背《{l.shortTitle}》（{l.flashcardCount} 张）
            </option>
          ))}
        </select>
      </div>

      {/* Flashcard Stage */}
      <div className="px-4">
        {!card ? (
          <div className="card rounded-3xl p-10 text-center space-y-2">
            <p className="text-base font-bold" style={{ color: 'var(--success)' }}>
              当前分组已全部复习完成！
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              可切换其他分类或点击下方重温全部卡片
            </p>
            <button
              type="button"
              onClick={() => {
                setFilterCat('all');
                setFilterLawId('all');
                setCursor(0);
              }}
              className="mt-2 inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-bold"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              浏览全部 {flashcards.length} 张
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="card rounded-3xl p-5 min-h-[260px] flex flex-col justify-between space-y-5">
              {/* Top Meta */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                    style={{ backgroundColor: TAG_META[card.tag].bg, color: TAG_META[card.tag].fg }}
                  >
                    {TAG_META[card.tag].label}
                  </span>
                  {card.isNew2026 && (
                    <span
                      className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                      style={{ backgroundColor: 'var(--badge-new-bg)', color: 'var(--badge-new-text)' }}
                    >
                      2026新修
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {(cursor % deck.length) + 1} / {deck.length}
                </span>
              </div>

              {/* Cloze Body */}
              <div className="text-[16px] leading-[2.05] font-medium" style={{ color: 'var(--text)' }}>
                {renderClozeText(card)}
              </div>

              {/* Source & Tools */}
              <div
                className="flex items-center justify-between border-t pt-3 text-xs"
                style={{ borderColor: 'var(--border)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--primary)' }}>
                  《{card.lawTitle}》{card.articleNum}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleAll}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                  >
                    {allRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {allRevealed ? '全部隐藏' : '显示全部'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLaw(card.lawId, card.articleId)}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    原文
                  </button>
                </div>
              </div>
            </div>

            {/* SM-2 Rating Buttons */}
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'again' as const, label: '不记得', bg: 'var(--danger-bg)', fg: 'var(--danger)' },
                  { id: 'hard' as const, label: '模糊', bg: 'var(--warning-bg)', fg: 'var(--warning)' },
                  { id: 'good' as const, label: '掌握', bg: 'var(--success-bg)', fg: 'var(--success)' },
                ]
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => handleRate(btn.id)}
                  className="rounded-2xl py-3 text-center transition-transform active:scale-95 border"
                  style={{ backgroundColor: btn.bg, color: btn.fg, borderColor: 'transparent' }}
                >
                  <div className="text-sm font-bold">{btn.label}</div>
                  <div className="text-[10px] opacity-80">
                    {formatIntervalHint(reviewMap[card.id], btn.id)}后复习
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
