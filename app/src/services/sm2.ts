import type { CategoryId, FlashcardReviewRecord, RatingChoice } from '../types';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Lightweight SM-2 spaced repetition scheduler for mobile cloze flashcards:
 * - again: retry in 10 minutes, reset repetitions
 * - hard:  1 day interval (or half current), slight ease drop
 * - good:  1d -> 3d -> 7d -> 15d -> round(interval * easeFactor)
 */
export function scheduleNextReview(
  existing: FlashcardReviewRecord | undefined,
  cardId: string,
  lawId: string,
  category: CategoryId,
  rating: RatingChoice,
  now: number = Date.now(),
): FlashcardReviewRecord {
  let easeFactor = existing?.easeFactor ?? 2.5;
  let repetitions = existing?.repetitions ?? 0;
  let intervalDays = existing?.intervalDays ?? 0;
  let nextReviewAt = now + TEN_MINUTES_MS;

  if (rating === 'again') {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)));
    nextReviewAt = now + TEN_MINUTES_MS;
  } else if (rating === 'hard') {
    repetitions = Math.max(1, repetitions);
    intervalDays = intervalDays <= 1 ? 1 : Math.max(1, Math.round(intervalDays * 0.8));
    easeFactor = Math.max(1.3, Number((easeFactor - 0.1).toFixed(2)));
    nextReviewAt = now + intervalDays * DAY_MS;
  } else {
    // good
    repetitions += 1;
    if (repetitions === 1) {
      intervalDays = 1;
    } else if (repetitions === 2) {
      intervalDays = 3;
    } else if (repetitions === 3) {
      intervalDays = 7;
    } else if (repetitions === 4) {
      intervalDays = 15;
    } else {
      intervalDays = Math.min(90, Math.round(intervalDays * easeFactor));
    }
    easeFactor = Math.min(3.0, Number((easeFactor + 0.05).toFixed(2)));
    nextReviewAt = now + intervalDays * DAY_MS;
  }

  return {
    cardId,
    lawId,
    category,
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewAt,
    lastReviewedAt: now,
  };
}

export function formatIntervalHint(
  existing: FlashcardReviewRecord | undefined,
  rating: RatingChoice,
): string {
  if (rating === 'again') return '10分钟';
  const next = scheduleNextReview(existing, 'tmp', 'tmp', 'water_core', rating, 0);
  if (next.intervalDays <= 1) return '1天';
  return `${next.intervalDays}天`;
}
