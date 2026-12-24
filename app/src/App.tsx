import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type {
  AnsweredQuestionRecord,
  AppSettings,
  BlockedQuestionRecord,
  CustomDocRecord,
  ExamHistoryRecord,
  Flashcard,
  FlashcardReviewRecord,
  Manifest,
  Question,
  WrongQuestionRecord,
} from './types';
import { DEFAULT_SETTINGS, db, getSettings, saveSettings } from './db/database';
import { loadBuiltinQuestions, loadFlashcards, loadManifest } from './services/dataLoader';
import { registerPwaServiceWorker } from './services/pwa';
import { BottomNav, type RootTab } from './components/BottomNav';
import { Toast } from './components/Toast';
import { LawsPage } from './pages/LawsPage';
import { LawReaderPage } from './pages/LawReaderPage';
import { CustomDocReaderPage } from './pages/CustomDocReaderPage';
import { QuizHubPage } from './pages/QuizHubPage';
import { QuizSessionPage } from './pages/QuizSessionPage';
import { MemorizePage } from './pages/MemorizePage';
import { ProfilePage } from './pages/ProfilePage';
import { BookmarksNotesPage } from './pages/BookmarksNotesPage';
import { BlockedQuestionsPage } from './pages/BlockedQuestionsPage';
import { AiLawGeneratorModal } from './components/AiLawGeneratorModal';

type StackView =
  | { kind: 'law-reader'; lawId: string; articleId?: string }
  | { kind: 'custom-doc'; doc: CustomDocRecord; sectionId?: string }
  | {
      kind: 'quiz-session';
      mode: 'practice' | 'wrong' | 'mock' | 'review';
      title: string;
      questions: Question[];
      durationMin?: number;
      initialAnswers?: Record<string, string[]>;
    }
  | { kind: 'bookmarks-notes'; tab: 'bookmarks' | 'notes' }
  | { kind: 'blocked-questions' };

export function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [builtinQuestions, setBuiltinQuestions] = useState<Question[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [customQuestions, setCustomQuestions] = useState<Question[]>([]);
  const [customDocs, setCustomDocs] = useState<CustomDocRecord[]>([]);
  const [wrongQuestions, setWrongQuestions] = useState<WrongQuestionRecord[]>([]);
  const [blockedQuestions, setBlockedQuestions] = useState<BlockedQuestionRecord[]>([]);
  const [answeredMap, setAnsweredMap] = useState<Record<string, AnsweredQuestionRecord>>({});
  const [examHistory, setExamHistory] = useState<ExamHistoryRecord[]>([]);
  const [reviewMap, setReviewMap] = useState<Record<string, FlashcardReviewRecord>>({});
  const [aiGenLawId, setAiGenLawId] = useState<string | null>(null);
  const [showAiGen, setShowAiGen] = useState(false);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [noteCount, setNoteCount] = useState(0);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tab, setTab] = useState<RootTab>('laws');
  const [stack, setStack] = useState<StackView[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastBackRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const refreshLocalData = useCallback(async () => {
    const [bms, nts, wrongs, blocked, answeredList, exams, revs, cqs, cdocs, cfg] = await Promise.all([
      db.bookmarks.count(),
      db.notes.count(),
      db.wrongQuestions.orderBy('lastWrongAt').reverse().toArray(),
      db.blockedQuestions.orderBy('blockedAt').reverse().toArray(),
      db.answeredQuestions.toArray(),
      db.examHistory.orderBy('finishedAt').reverse().toArray(),
      db.flashcardReviews.toArray(),
      db.customQuestions.orderBy('createdAt').reverse().toArray(),
      db.customDocs.orderBy('createdAt').reverse().toArray(),
      getSettings(),
    ]);
    setBookmarkCount(bms);
    setNoteCount(nts);
    setWrongQuestions(wrongs);
    setBlockedQuestions(blocked);
    const am: Record<string, AnsweredQuestionRecord> = {};
    answeredList.forEach((a) => {
      am[a.questionId] = a;
    });
    setAnsweredMap(am);
    setExamHistory(exams);
    const rm: Record<string, FlashcardReviewRecord> = {};
    revs.forEach((r) => {
      rm[r.cardId] = r;
    });
    setReviewMap(rm);
    setCustomQuestions(cqs);
    setCustomDocs(cdocs);
    setSettings(cfg);
  }, []);

  // Load offline bundles + IndexedDB state on startup
  useEffect(() => {
    Promise.all([loadManifest(), loadBuiltinQuestions(), loadFlashcards()])
      .then(([m, qs, fcs]) => {
        setManifest(m);
        setBuiltinQuestions(qs);
        setFlashcards(fcs);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : '离线数据加载失败');
      });
    refreshLocalData().catch(() => {});
  }, [refreshLocalData]);

  // Register offline PWA Service Worker on web/iOS (no-op on native Android APK)
  useEffect(() => {
    registerPwaServiceWorker(() => {
      showToast('发现新版本，关闭并重新打开水法通即可生效');
    });
  }, [showToast]);

  // Apply theme, font size, line height to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    root.setAttribute('data-font', settings.fontSize);
    root.setAttribute('data-lh', settings.lineHeight);
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({
        style: settings.theme === 'dark' ? Style.Dark : Style.Dark,
      }).catch(() => {});
      StatusBar.setBackgroundColor({
        color: settings.theme === 'dark' ? '#0F172A' : '#0E5A8A',
      }).catch(() => {});
    }
  }, [settings.theme, settings.fontSize, settings.lineHeight]);

  // Handle Android hardware / gesture back button
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapApp.addListener('backButton', () => {
      setStack((cur) => {
        if (cur.length > 0) {
          return cur.slice(0, -1);
        }
        const now = Date.now();
        if (now - lastBackRef.current < 2000) {
          CapApp.exitApp();
        } else {
          lastBackRef.current = now;
          showToast('再按一次返回键退出水法通');
        }
        return cur;
      });
    });
    return () => {
      listener.then((h) => h.remove()).catch(() => {});
    };
  }, [showToast]);

  const handleUpdateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
  }, []);

  const popView = useCallback(() => {
    setStack((cur) => cur.slice(0, -1));
    refreshLocalData().catch(() => {});
  }, [refreshLocalData]);

  // Register offline PWA Service Worker on web/iOS (no-op on native Android APK)
  useEffect(() => {
    registerPwaServiceWorker(() => {
      showToast('发现新版本，关闭并重新打开水法通即可生效');
    });
  }, [showToast]);

  const openLaw = useCallback((lawId: string, articleId?: string) => {
    setStack((cur) => [...cur, { kind: 'law-reader', lawId, articleId }]);
  }, []);

  const openCustomDoc = useCallback((doc: CustomDocRecord, sectionId?: string) => {
    setStack((cur) => [...cur, { kind: 'custom-doc', doc, sectionId }]);
  }, []);

  const startQuiz = useCallback(
    (mode: 'practice' | 'wrong' | 'mock', title: string, questions: Question[], durationMin?: number) => {
      setStack((cur) => [...cur, { kind: 'quiz-session', mode, title, questions, durationMin }]);
    },
    [],
  );

  const reviewExam = useCallback((record: ExamHistoryRecord) => {
    setStack((cur) => [
      ...cur,
      {
        kind: 'quiz-session',
        mode: 'review',
        title: `${record.title} · 复盘`,
        questions: record.questions,
        initialAnswers: record.userAnswers,
      },
    ]);
  }, []);

  const openAiLawGenerator = useCallback((lawId?: string) => {
    setAiGenLawId(lawId || null);
    setShowAiGen(true);
  }, []);

  const dueCount = useMemo(() => {
    const now = Date.now();
    return flashcards.filter((fc) => {
      const r = reviewMap[fc.id];
      return !r || r.nextReviewAt <= now;
    }).length;
  }, [flashcards, reviewMap]);

  const masteredCards = useMemo(
    () => Object.values(reviewMap).filter((r) => r.intervalDays >= 3).length,
    [reviewMap],
  );

  if (loadError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center p-6 text-center" style={{ color: 'var(--danger)' }}>
        <p className="text-base font-bold">离线数据包加载失败</p>
        <p className="mt-2 text-xs">{loadError}</p>
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3" style={{ backgroundColor: 'var(--bg)' }}>
        <div
          className="flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-white shadow-md"
          style={{ background: 'linear-gradient(135deg, #0E5A8A 0%, #0284C7 100%)' }}
        >
          水
        </div>
        <p className="text-sm font-bold" style={{ color: 'var(--primary)' }}>
          水法通 · 正在加载离线法库…
        </p>
      </div>
    );
  }

  const topView = stack.length > 0 ? stack[stack.length - 1] : null;

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      {topView ? (
        topView.kind === 'law-reader' ? (
          <LawReaderPage
            lawId={topView.lawId}
            initialArticleId={topView.articleId}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onBack={popView}
            onToast={showToast}
            onStartAiQuestions={(qs) => startQuiz('practice', 'AI 现场命题练习', qs)}
            onOpenAiLawGenerator={openAiLawGenerator}
            onDataChanged={refreshLocalData}
          />
        ) : topView.kind === 'custom-doc' ? (
          <CustomDocReaderPage
            doc={topView.doc}
            initialSectionId={topView.sectionId}
            onBack={popView}
          />
        ) : topView.kind === 'quiz-session' ? (
          <QuizSessionPage
            mode={topView.mode}
            title={topView.title}
            questions={topView.questions}
            durationMin={topView.durationMin}
            initialAnswers={topView.initialAnswers}
            manifest={manifest}
            settings={settings}
            onBack={popView}
            onDataChanged={refreshLocalData}
            onToast={showToast}
          />
        ) : topView.kind === 'blocked-questions' ? (
          <BlockedQuestionsPage
            items={blockedQuestions}
            onBack={popView}
            onDataChanged={refreshLocalData}
            onToast={showToast}
          />
        ) : (
          <BookmarksNotesPage
            initialTab={topView.tab}
            onBack={popView}
            onOpenLaw={openLaw}
            onToast={showToast}
          />
        )
      ) : (
        <>
          {tab === 'laws' && (
            <LawsPage
              manifest={manifest}
              customDocs={customDocs}
              onRefreshCustomDocs={refreshLocalData}
              onOpenLaw={openLaw}
              onOpenCustomDoc={openCustomDoc}
              onToast={showToast}
            />
          )}
          {tab === 'quiz' && (
            <QuizHubPage
              manifest={manifest}
              builtinQuestions={builtinQuestions}
              customQuestions={customQuestions}
              wrongQuestions={wrongQuestions}
              blockedQuestions={blockedQuestions}
              answeredMap={answeredMap}
              examHistory={examHistory}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onStartQuiz={startQuiz}
              onReviewExam={reviewExam}
              onOpenBlocked={() =>
                setStack((cur) => [...cur, { kind: 'blocked-questions' }])
              }
              onOpenAiLawGenerator={openAiLawGenerator}
              onDataChanged={refreshLocalData}
              onToast={showToast}
            />
          )}
          {tab === 'memorize' && (
            <MemorizePage
              manifest={manifest}
              flashcards={flashcards}
              reviewMap={reviewMap}
              onReviewUpdated={(rec) =>
                setReviewMap((prev) => ({ ...prev, [rec.cardId]: rec }))
              }
              onOpenLaw={openLaw}
              onToast={showToast}
            />
          )}
          {tab === 'profile' && (
            <ProfilePage
              settings={settings}
              stats={{
                bookmarks: bookmarkCount,
                notes: noteCount,
                wrongCount: wrongQuestions.length,
                blockedCount: blockedQuestions.length,
                exams: examHistory.length,
                customQs: customQuestions.length,
                masteredCards,
              }}
              onUpdateSettings={handleUpdateSettings}
              onOpenBookmarks={(t) =>
                setStack((cur) => [...cur, { kind: 'bookmarks-notes', tab: t }])
              }
              onOpenBlocked={() =>
                setStack((cur) => [...cur, { kind: 'blocked-questions' }])
              }
              onDataChanged={refreshLocalData}
              onToast={showToast}
            />
          )}
          <BottomNav
            active={tab}
            onChange={setTab}
            wrongCount={wrongQuestions.length}
            dueCount={dueCount > 99 ? 0 : dueCount}
          />
        </>
      )}

      {showAiGen && manifest && (
        <AiLawGeneratorModal
          manifest={manifest}
          initialLawId={aiGenLawId || undefined}
          settings={settings}
          onClose={() => setShowAiGen(false)}
          onDataChanged={refreshLocalData}
          onStartPractice={(t, qs) => startQuiz('practice', t, qs)}
          onToast={showToast}
        />
      )}

      <Toast message={toast} />
    </div>
  );
}

export default App;
