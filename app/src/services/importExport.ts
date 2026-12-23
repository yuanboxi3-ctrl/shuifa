import * as XLSX from 'xlsx';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { db } from '../db/database';
import type {
  BackupPayload,
  CustomDocRecord,
  CustomDocSection,
  Question,
  QuestionOption,
  QuestionType,
} from '../types';

function normalizeType(raw: unknown): QuestionType {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('多选') || s === 'multiple' || s === 'multi') return 'multiple';
  if (s.includes('判断') || s === 'judge' || s === 'tf' || s === 'boolean') return 'judge';
  return 'single';
}

function normalizeAnswer(raw: unknown, type: QuestionType): string[] {
  const s = String(raw || '').trim().toUpperCase();
  if (type === 'judge') {
    if (s === '对' || s === '正确' || s === 'TRUE' || s === 'T' || s === '√' || s === 'A') return ['A'];
    if (s === '错' || s === '错误' || s === 'FALSE' || s === 'F' || s === '×' || s === 'B') return ['B'];
  }
  const letters = s.replace(/[^A-F]/g, '').split('').filter(Boolean);
  return [...new Set(letters)].sort();
}

function pickField(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const key of Object.keys(row)) {
    const k = key.trim().toLowerCase();
    for (const a of aliases) {
      if (k === a.toLowerCase()) return row[key];
    }
  }
  return undefined;
}

/** Parse array of raw row objects (from JSON, CSV, or XLSX) into Question[]. */
export function parseQuestionRows(
  rows: Record<string, unknown>[],
  bankName: string,
): { questions: Question[]; skipped: number } {
  const now = Date.now();
  const questions: Question[] = [];
  let skipped = 0;

  rows.forEach((row, idx) => {
    const stem = String(pickField(row, ['题干', '题目', '问题', 'stem', 'question']) || '').trim();
    if (!stem) {
      skipped += 1;
      return;
    }

    const rawType = pickField(row, ['题型', '类型', 'type']);
    const rawAns = pickField(row, ['答案', '正确答案', 'answer']);
    const type = normalizeType(rawType);
    const answer = normalizeAnswer(rawAns, type);

    let options: QuestionOption[] = [];
    const existingOptions = pickField(row, ['options', '选项']);
    if (Array.isArray(existingOptions)) {
      options = existingOptions
        .filter((o) => o && typeof o === 'object' && 'key' in o && 'text' in o)
        .map((o) => ({
          key: String((o as QuestionOption).key).trim().toUpperCase(),
          text: String((o as QuestionOption).text).trim(),
        }));
    } else if (type === 'judge') {
      options = [
        { key: 'A', text: '正确' },
        { key: 'B', text: '错误' },
      ];
    } else {
      const optDefs: Array<[string, string[]]> = [
        ['A', ['选项a', 'a', 'optA', 'optionA']],
        ['B', ['选项b', 'b', 'optB', 'optionB']],
        ['C', ['选项c', 'c', 'optC', 'optionC']],
        ['D', ['选项d', 'd', 'optD', 'optionD']],
        ['E', ['选项e', 'e', 'optE', 'optionE']],
        ['F', ['选项f', 'f', 'optF', 'optionF']],
      ];
      for (const [k, aliases] of optDefs) {
        const val = pickField(row, aliases);
        if (val !== undefined && String(val).trim() !== '') {
          options.push({ key: k, text: String(val).trim() });
        }
      }
    }

    if (options.length < 2 || answer.length === 0) {
      skipped += 1;
      return;
    }
    const validKeys = new Set(options.map((o) => o.key));
    if (answer.some((a) => !validKeys.has(a))) {
      skipped += 1;
      return;
    }

    const lawTitle = String(pickField(row, ['所属法规', '法规', '来源', 'lawTitle', 'law']) || bankName).trim();
    const articleNum = String(pickField(row, ['条号', '条款', 'articleNum']) || '').trim();
    const explanation = String(pickField(row, ['解析', '答案解析', '说明', 'explanation']) || '').trim();
    const category = String(pickField(row, ['分类', 'category']) || 'water_core').trim();

    questions.push({
      id: `imp_${now}_${idx}`,
      type,
      category,
      lawId: 'custom',
      lawTitle,
      articleId: '',
      articleNum,
      stem,
      options,
      answer,
      explanation: explanation || `正确答案：${answer.join('、')}`,
      source: 'imported',
      bankName,
      createdAt: now,
    });
  });

  return { questions, skipped };
}

export async function parseQuestionFile(file: File): Promise<{ questions: Question[]; skipped: number; bankName: string }> {
  const bankName = file.name.replace(/\.(xlsx|xls|csv|json)$/i, '') || '外部题库';
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (ext === 'json') {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : [];
    const { questions, skipped } = parseQuestionRows(arr as Record<string, unknown>[], bankName);
    return { questions, skipped, bankName };
  }

  // XLSX / XLS / CSV via SheetJS
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const { questions, skipped } = parseQuestionRows(rows, bankName);
  return { questions, skipped, bankName };
}

export async function saveTextFile(filename: string, content: string, mimeType = 'application/json'): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const res = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      url: res.uri,
      dialogTitle: '保存或分享文件',
    });
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadQuestionTemplate(): Promise<void> {
  const sample = [
    {
      题型: '单选',
      题干: '示例：根据《水法》规定，开发、利用、节约、保护水资源和防治水害，应当全面规划、统筹兼顾、（ ）。',
      选项A: '标本兼治、综合利用、讲求效益',
      选项B: '先开发后保护',
      选项C: '以局部利益为主',
      选项D: '由企业自主决定',
      答案: 'A',
      解析: '填写法条依据或解题说明',
      所属法规: '水法',
      条号: '第四条',
    },
    {
      题型: '多选',
      题干: '示例：下列属于习近平法治思想“十一个坚持”内容的有（ ）。',
      选项A: '坚持党对全面依法治国的领导',
      选项B: '坚持以人民为中心',
      选项C: '坚持中国特色社会主义法治道路',
      选项D: '坚持依宪治国、依宪执政',
      答案: 'ABCD',
      解析: '多选答案连续写字母如 ABC 或 ABCD',
      所属法规: '习近平法治思想学习纲要',
      条号: '',
    },
    {
      题型: '判断',
      题干: '示例：水资源属于国家所有。',
      选项A: '正确',
      选项B: '错误',
      答案: 'A',
      解析: '判断题答案可填 A/B 或 正确/错误',
      所属法规: '水法',
      条号: '第三条',
    },
  ];
  const json = JSON.stringify(sample, null, 2);
  await saveTextFile('shuifatong-题库导入模板.json', json, 'application/json');
}

export async function parseCustomDocFile(file: File): Promise<CustomDocRecord> {
  const text = await file.text();
  const title = file.name.replace(/\.(txt|md)$/i, '') || '补充学习资料';
  const lines = text.split(/\r?\n/);
  const sections: CustomDocSection[] = [];
  let curHeading = '正文';
  let buf: string[] = [];
  let secIdx = 1;

  const flush = () => {
    const content = buf.join('\n').trim();
    if (content) {
      sections.push({ id: `s${secIdx++}`, heading: curHeading, text: content });
    }
    buf = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (/^#{1,3}\s+/.test(line)) {
      flush();
      curHeading = line.replace(/^#{1,3}\s+/, '').trim();
    } else if (/^第[一二三四五六七八九十百]+[章节条编]/.test(line) && line.length <= 45) {
      flush();
      curHeading = line;
    } else {
      if (line) buf.push(line);
    }
  }
  flush();

  if (sections.length === 0) {
    sections.push({ id: 's1', heading: '全文', text: text.trim() });
  }

  return {
    id: `doc_${Date.now()}`,
    title,
    sourceName: file.name,
    sections,
    charCount: text.length,
    createdAt: Date.now(),
  };
}

export async function exportFullBackup(): Promise<string> {
  const [
    bookmarks,
    notes,
    readProgress,
    wrongQuestions,
    answeredQuestions,
    blockedQuestions,
    examHistory,
    flashcardReviews,
    customQuestions,
    customDocs,
    settings,
  ] = await Promise.all([
    db.bookmarks.toArray(),
    db.notes.toArray(),
    db.readProgress.toArray(),
    db.wrongQuestions.toArray(),
    db.answeredQuestions.toArray(),
    db.blockedQuestions.toArray(),
    db.examHistory.toArray(),
    db.flashcardReviews.toArray(),
    db.customQuestions.toArray(),
    db.customDocs.toArray(),
    db.settings.get('default'),
  ]);

  const payload: BackupPayload = {
    app: 'shuifatong',
    version: 1,
    exportedAt: new Date().toISOString(),
    bookmarks,
    notes,
    readProgress,
    wrongQuestions,
    answeredQuestions,
    blockedQuestions,
    examHistory,
    flashcardReviews,
    customQuestions,
    customDocs,
    settings,
  };

  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const filename = `shuifatong-backup-${stamp}.json`;
  await saveTextFile(filename, JSON.stringify(payload), 'application/json');
  return filename;
}

export async function importFullBackup(file: File): Promise<{ items: number }> {
  const text = await file.text();
  const data = JSON.parse(text) as Partial<BackupPayload>;
  if (data.app !== 'shuifatong') {
    throw new Error('备份文件格式不匹配（不是水法通导出的数据）');
  }

  let items = 0;
  await db.transaction(
    'rw',
    [
      db.bookmarks,
      db.notes,
      db.readProgress,
      db.wrongQuestions,
      db.answeredQuestions,
      db.blockedQuestions,
      db.examHistory,
      db.flashcardReviews,
      db.customQuestions,
      db.customDocs,
      db.settings,
    ],
    async () => {
      if (Array.isArray(data.bookmarks) && data.bookmarks.length > 0) {
        for (const b of data.bookmarks) {
          await db.bookmarks.put({ ...b, id: undefined });
        }
        items += data.bookmarks.length;
      }
      if (Array.isArray(data.notes) && data.notes.length > 0) {
        for (const n of data.notes) {
          await db.notes.put({ ...n, id: undefined });
        }
        items += data.notes.length;
      }
      if (Array.isArray(data.readProgress) && data.readProgress.length > 0) {
        await db.readProgress.bulkPut(data.readProgress);
        items += data.readProgress.length;
      }
      if (Array.isArray(data.wrongQuestions) && data.wrongQuestions.length > 0) {
        await db.wrongQuestions.bulkPut(data.wrongQuestions);
        items += data.wrongQuestions.length;
      }
      if (Array.isArray(data.answeredQuestions) && data.answeredQuestions.length > 0) {
        await db.answeredQuestions.bulkPut(data.answeredQuestions);
        items += data.answeredQuestions.length;
      }
      if (Array.isArray(data.blockedQuestions) && data.blockedQuestions.length > 0) {
        await db.blockedQuestions.bulkPut(data.blockedQuestions);
        items += data.blockedQuestions.length;
      }
      if (Array.isArray(data.examHistory) && data.examHistory.length > 0) {
        await db.examHistory.bulkPut(data.examHistory.map((e) => ({ ...e, id: undefined })));
        items += data.examHistory.length;
      }
      if (Array.isArray(data.flashcardReviews) && data.flashcardReviews.length > 0) {
        await db.flashcardReviews.bulkPut(data.flashcardReviews);
        items += data.flashcardReviews.length;
      }
      if (Array.isArray(data.customQuestions) && data.customQuestions.length > 0) {
        await db.customQuestions.bulkPut(data.customQuestions);
        items += data.customQuestions.length;
      }
      if (Array.isArray(data.customDocs) && data.customDocs.length > 0) {
        await db.customDocs.bulkPut(data.customDocs);
        items += data.customDocs.length;
      }
      if (data.settings) {
        await db.settings.put({ ...data.settings, id: 'default' });
        items += 1;
      }
    },
  );
  return { items };
}
