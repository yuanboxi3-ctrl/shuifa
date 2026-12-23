import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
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
import { detectHorizontalSwipe } from '../services/quizEngine';

interface Props {
  manifest: Manifest;
  flashcards: Flashcard[];
  reviewMap: Record<string, FlashcardReviewRecord>;
  onReviewUpdated: (rec: FlashcardReviewRecord) => void;
  onOpenLaw: (lawId: string, articleId: string) => void;
  onToast: (msg: string) => void;
}

const TAG_META: Record<ClozeTag, { label: string; bg: string; fg: string }> = {
  principle: { label: '核心原则', bg: 'var(--badge-principle-bg)', fg: 'var(--badge-principle-text)' },
  case: { label: '实务案例', bg: 'var(--badge-case-bg)', fg: 'var(--badge-case-text)' },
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
  const [filterCat, setFilterCat] = useState<CategoryId | 'all' | '2026' | 'due' | 'core'>('due');
  const [filterLawId, setFilterLawId] = useState<string>('all');
  const [cursor, setCursor] = useState(0);
  const [revealedSpans, setRevealedSpans] = useState<Set<number>>(new Set());

  // Silky drag-following swipe state (decoupled from entrance animation so taps never jitter)
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [enterAnim, setEnterAnim] = useState<'left' | 'right' | null>(null);
  const [animKey, setAnimKey] = useState(0);
  const touchRef = useRef<{ x: number; y: number; axis: 'h' | 'v' | null } | null>(null);
  const didDragRef = useRef(false);

  const now = useMemo(() => Date.now(), [reviewMap, filterCat, filterLawId]);

  const dueCount = useMemo(
    () =>
      flashcards.filter((fc) => {
        const r = reviewMap[fc.id];
        return !r || r.nextReviewAt <= now;
      }).length,
    [flashcards, reviewMap, now],
  );

  const coreCount = useMemo(
    () => flashcards.filter((fc) => fc.tag === 'principle' || fc.tag === 'case').length,
    [flashcards],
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
    } else if (filterCat === 'core') {
      list = list.filter((fc) => fc.tag === 'principle' || fc.tag === 'case');
    } else if (filterCat === '2026') {
      list = list.filter((fc) => fc.isNew2026);
    } else if (filterCat !== 'all') {
      list = list.filter((fc) => fc.category === filterCat);
    }
    return list;
  }, [flashcards, filterCat, filterLawId, reviewMap, now]);

  const card = deck.length > 0 ? deck[((cursor % deck.length) + deck.length) % deck.length] : null;
  const displayIdx = deck.length > 0 ? (((cursor % deck.length) + deck.length) % deck.length) + 1 : 0;
  const allRevealed = card ? card.spans.every((_, idx) => revealedSpans.has(idx)) : false;

  const resetReveal = () => setRevealedSpans(new Set());

  const stepCard = (delta: number) => {
    if (deck.length <= 1) return;
    setEnterAnim(delta > 0 ? 'right' : 'left');
    setAnimKey((k) => k + 1);
    setCursor((c) => c + delta);
    resetReveal();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    didDragRef.current = false;
    touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchRef.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchRef.current.x;
    const dy = e.touches[0].clientY - touchRef.current.y;

    if (touchRef.current.axis === null) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        touchRef.current.axis = 'h';
        didDragRef.current = true;
        setIsDragging(true);
      } else if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        touchRef.current.axis = 'v';
        return;
      } else {
        return;
      }
    }

    if (touchRef.current.axis === 'h') {
      setDragX(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (isDragging) setIsDragging(false);
    setDragX(0);

    if (!start || start.axis !== 'h' || e.changedTouches.length !== 1) {
      return;
    }
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;

    const dir = detectHorizontalSwipe(dx, dy, 48);
    if (dir === 'left') stepCard(1);
    else if (dir === 'right') stepCard(-1);
  };

  const handleTouchCancel = () => {
    touchRef.current = null;
    didDragRef.current = false;
    if (isDragging) setIsDragging(false);
    setDragX(0);
  };

  const handleClickCapture = (e: React.MouseEvent) => {
    if (didDragRef.current) {
      e.preventDefault();
      e.stopPropagation();
      didDragRef.current = false;
    }
  };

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
    if (allRevealed) setRevealedSpans(new Set());
    else setRevealedSpans(new Set(card.spans.map((_, i) => i)));
  };

  const handleRate = async (rating: RatingChoice) => {
    if (!card) return;
    const prev = reviewMap[card.id];
    const nextRec = scheduleNextReview(prev, card.id, card.lawId, card.category, rating);
    await db.flashcardReviews.put(nextRec);
    onReviewUpdated(nextRec);
    setEnterAnim('right');
    setAnimKey((k) => k + 1);
    resetReveal();
    if (filterCat === 'due' && rating !== 'again') {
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
          onClick={(e) => {
            e.stopPropagation();
            handleToggleSpan(idx);
          }}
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

  const dragRotation = isDragging ? dragX * 0.045 : 0;

  return (
    <div className="mx-auto max-w-lg pb-24">
      {/* Header */}
      <header className="hero-header safe-top sticky top-0 z-30 px-4 pt-3.5 pb-3.5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[19px] font-extrabold tracking-wide">考点挖空背诵</h1>
            <p className="mt-0.5 text-[11px] text-white/80">
              今日待复习 {dueCount} 张 · 已巩固 {masteredCount} 张 · 核心原则/案例 {coreCount} 张
            </p>
          </div>
          <span className="rounded-full border border-white/20 bg-white/12 px-2.5 py-1 text-[10.5px] font-semibold backdrop-blur-sm">
            SM-2 记忆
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
            setFilterCat('core');
            setCursor(0);
            resetReveal();
          }}
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
          style={{
            backgroundColor: filterLawId === 'all' && filterCat === 'core' ? '#6D28D9' : 'var(--badge-case-bg)',
            color: filterLawId === 'all' && filterCat === 'core' ? '#FFFFFF' : 'var(--badge-case-text)',
          }}
        >
          原则与案例 ({coreCount})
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
              仅背《{l.shortTitle}》[权重{l.weight}]（{l.flashcardCount} 张）
            </option>
          ))}
        </select>
      </div>

      {/* Flashcard Stage with Stacked Depth & Silky Swipe */}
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
            <div className="relative pt-1 pb-2 overflow-hidden">
              {/* Subtle stacked deck card peeking underneath */}
              {deck.length > 1 && (
                <div
                  className="pointer-events-none absolute inset-x-3 top-4 bottom-0 rounded-3xl border opacity-55"
                  style={{
                    backgroundColor: 'var(--surface-solid)',
                    borderColor: 'var(--border)',
                    transform: 'scale(0.96)',
                  }}
                />
              )}

              {/* Active draggable & animated card */}
              <div
                key={`${card.id}-${animKey}`}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchCancel}
                onClickCapture={handleClickCapture}
                onAnimationEnd={() => setEnterAnim(null)}
                className={`card-elevated relative min-h-[270px] rounded-3xl p-5 flex flex-col justify-between space-y-5 touch-pan-y select-none ${
                  enterAnim === 'right'
                    ? 'anim-slide-in-right'
                    : enterAnim === 'left'
                      ? 'anim-slide-in-left'
                      : ''
                }`}
                style={{
                  transform:
                    isDragging && dragX !== 0
                      ? `translate3d(${dragX}px, 0, 0) rotate(${dragRotation}deg)`
                      : undefined,
                }}
              >
                {/* Drag direction pill indicator */}
                {isDragging && Math.abs(dragX) > 32 && (
                  <div
                    className={`pointer-events-none absolute top-3 ${dragX < 0 ? 'right-3' : 'left-3'} rounded-full px-2.5 py-0.5 text-[10px] font-bold shadow-sm`}
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-text)' }}
                  >
                    {dragX < 0 ? '下一张 →' : '← 上一张'}
                  </div>
                )}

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
                    {card.lawWeight && (
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: 'var(--badge-weight-bg)', color: 'var(--badge-weight-text)' }}
                      >
                        权重{card.lawWeight}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    {displayIdx} / {deck.length}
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
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleAll}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--text-secondary)' }}
                    >
                      {allRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {allRevealed ? '隐藏' : '揭晓'}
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
            </div>

            {/* Quick Prev / Swipe Hint / Next */}
            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => stepCard(-1)}
                className="inline-flex items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一张
              </button>
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                左右滑动卡片丝滑切换
              </span>
              <button
                type="button"
                onClick={() => stepCard(1)}
                className="inline-flex items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}
              >
                下一张
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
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
                  className="rounded-2xl py-3 text-center transition-transform active:scale-95"
                  style={{ backgroundColor: btn.bg, color: btn.fg }}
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
