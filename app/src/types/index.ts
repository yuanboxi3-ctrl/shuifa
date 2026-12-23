export type CategoryId =
  | 'water_core'
  | 'water_rules'
  | 'admin_general'
  | 'party_rules'
  | 'major_codes';

export type QuestionType = 'single' | 'multiple' | 'judge';
export type QuestionTag = 'case' | 'principle' | 'standard';
export type ClozeTag = 'principle' | 'case' | 'deadline' | 'fine' | 'authority' | 'modality';
export type ThemeMode = 'light' | 'sepia' | 'dark';
export type FontSizeMode = 'sm' | 'md' | 'lg' | 'xl';
export type LineHeightMode = 'compact' | 'normal' | 'relaxed';
export type RatingChoice = 'again' | 'hard' | 'good';

export interface CategoryMeta {
  id: CategoryId;
  name: string;
  shortName: string;
  defaultWeight: number;
  description: string;
}

export interface LawManifestItem {
  id: string;
  title: string;
  shortTitle: string;
  category: CategoryId;
  revisionDate: string;
  isNew2026: boolean;
  priority: number;
  weight: number;
  articleCount: number;
  charCount: number;
  questionCount: number;
  flashcardCount: number;
  tocCount: number;
}

export interface Manifest {
  version: string;
  generatedAt: string;
  totalLaws: number;
  totalArticles: number;
  totalChars: number;
  totalQuestions: number;
  totalFlashcards: number;
  missingSyllabusNote: string;
  categories: CategoryMeta[];
  laws: LawManifestItem[];
}

export interface TocEntry {
  id: string;
  level: 'part' | 'subpart' | 'chapter' | 'section';
  title: string;
  firstArticleIndex: number;
  articleId: string;
}

export interface Article {
  id: string;
  num: number;
  numText: string;
  text: string;
  part?: string;
  subpart?: string;
  chapter?: string;
  section?: string;
}

export interface LawDocument {
  id: string;
  title: string;
  shortTitle: string;
  category: CategoryId;
  revisionDate: string;
  isNew2026: boolean;
  priority: number;
  weight: number;
  note: string;
  preamble: string[];
  toc: TocEntry[];
  articles: Article[];
  articleCount: number;
  charCount: number;
}

export interface SearchChunkItem {
  lawId: string;
  lawTitle: string;
  category: CategoryId;
  isNew2026: boolean;
  lawWeight?: number;
  articleId: string;
  numText: string;
  text: string;
}

export interface SearchResult {
  lawId: string;
  lawTitle: string;
  category: CategoryId;
  isNew2026: boolean;
  lawWeight?: number;
  articleId: string;
  numText: string;
  snippet: string;
  isCustomDoc?: boolean;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface Question {
  id: string;
  type: QuestionType;
  category: CategoryId | string;
  lawId: string;
  lawTitle: string;
  isNew2026?: boolean;
  lawWeight?: number;
  questionTag?: QuestionTag;
  articleId: string;
  articleNum: string;
  stem: string;
  options: QuestionOption[];
  answer: string[];
  explanation: string;
  originalText?: string;
  source: 'builtin' | 'imported' | 'ai';
  bankName?: string;
  createdAt?: number;
}

export interface ClozeSpan {
  start: number;
  end: number;
  type: ClozeTag;
  answer: string;
}

export interface Flashcard {
  id: string;
  lawId: string;
  lawTitle: string;
  category: CategoryId;
  isNew2026: boolean;
  lawWeight?: number;
  articleId: string;
  articleNum: string;
  tag: ClozeTag;
  text: string;
  spans: ClozeSpan[];
}

export interface BookmarkRecord {
  id?: number;
  lawId: string;
  lawTitle: string;
  articleId: string;
  articleNum: string;
  excerpt: string;
  createdAt: number;
}

export interface NoteRecord {
  id?: number;
  lawId: string;
  lawTitle: string;
  articleId: string;
  articleNum: string;
  content: string;
  updatedAt: number;
}

export interface ReadProgressRecord {
  lawId: string;
  lastArticleId: string;
  lastArticleNum: string;
  lastArticleIndex: number;
  totalArticles: number;
  updatedAt: number;
}

export interface WrongQuestionRecord {
  questionId: string;
  lawId: string;
  lawTitle: string;
  category: string;
  wrongCount: number;
  correctStreak: number;
  lastWrongAt: number;
  lastAnsweredAt: number;
  snapshot?: Question;
}

export interface AnsweredQuestionRecord {
  questionId: string;
  lawId: string;
  category: string;
  isCorrect: boolean;
  attempts: number;
  answeredAt: number;
}

export interface BlockedQuestionRecord {
  questionId: string;
  lawId: string;
  lawTitle: string;
  category: string;
  type: QuestionType;
  stem: string;
  blockedAt: number;
}

export interface CategoryScore {
  category: string;
  correct: number;
  total: number;
}

export interface ExamHistoryRecord {
  id?: number;
  title: string;
  startedAt: number;
  finishedAt: number;
  durationSec: number;
  usedSec: number;
  score: number;
  totalScore: number;
  correctCount: number;
  totalCount: number;
  categoryScores: CategoryScore[];
  questions: Question[];
  userAnswers: Record<string, string[]>;
}

export interface FlashcardReviewRecord {
  cardId: string;
  lawId: string;
  category: CategoryId;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: number;
  lastReviewedAt: number;
}

export interface CustomDocSection {
  id: string;
  heading: string;
  text: string;
}

export interface CustomDocRecord {
  id: string;
  title: string;
  sourceName: string;
  sections: CustomDocSection[];
  charCount: number;
  createdAt: number;
}

export interface LlmConfig {
  provider: 'deepseek' | 'qwen' | 'siliconflow' | 'custom';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface MockExamConfig {
  singleCount: number;
  multipleCount: number;
  judgeCount: number;
  durationMin: number;
  weights: Record<CategoryId, number>;
}

export interface AppSettings {
  id: 'default';
  theme: ThemeMode;
  fontSize: FontSizeMode;
  lineHeight: LineHeightMode;
  highlightKeywords: boolean;
  examDate: string;
  mockConfig: MockExamConfig;
  llmConfig: LlmConfig;
}

export interface BackupPayload {
  app: 'shuifatong';
  version: 1;
  exportedAt: string;
  bookmarks: BookmarkRecord[];
  notes: NoteRecord[];
  readProgress: ReadProgressRecord[];
  wrongQuestions: WrongQuestionRecord[];
  answeredQuestions?: AnsweredQuestionRecord[];
  blockedQuestions?: BlockedQuestionRecord[];
  examHistory: ExamHistoryRecord[];
  flashcardReviews: FlashcardReviewRecord[];
  customQuestions: Question[];
  customDocs: CustomDocRecord[];
  settings?: AppSettings;
}
