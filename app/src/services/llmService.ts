import type { CategoryId, LawDocument, LlmConfig, Question, QuestionType } from '../types';

export const LLM_PRESETS: Array<{
  id: LlmConfig['provider'];
  name: string;
  baseUrl: string;
  defaultModel: string;
}> = [
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  {
    id: 'qwen',
    name: '通义千问 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 (SiliconFlow)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
  },
  { id: 'custom', name: '自定义 OpenAI 兼容', baseUrl: '', defaultModel: '' },
];

function normalizeEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  return `${clean}/chat/completions`;
}

async function callChatCompletion(
  config: LlmConfig,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  temperature = 0.3,
): Promise<string> {
  if (!config.apiKey.trim()) {
    throw new Error('请先在“我的 → AI 大模型设置”中填写 API Key');
  }
  if (!config.baseUrl.trim() || !config.model.trim()) {
    throw new Error('请填写完整的接口地址（Base URL）和模型名称');
  }

  const endpoint = normalizeEndpoint(config.baseUrl);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model.trim(),
      messages,
      temperature,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AI 接口请求失败 (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('AI 接口返回内容为空');
  }
  return content;
}

export async function testLlmConnection(config: LlmConfig): Promise<string> {
  const reply = await callChatCompletion(
    config,
    [{ role: 'user', content: '请只回复“连接成功”四个字。' }],
    0,
  );
  return reply;
}

export async function explainWithAi(config: LlmConfig, context: string): Promise<string> {
  return callChatCompletion(
    config,
    [
      {
        role: 'system',
        content:
          '你是资深水利依法行政与行政执法培训专家。请用简洁清晰的中文要点，帮备考人员拆解考点、指出易混淆点，并给出1个简短的水利执法实务场景示例。不要使用冗长客套话。',
      },
      { role: 'user', content: context },
    ],
    0.4,
  );
}

interface RawAiQuestion {
  type?: string;
  stem?: string;
  options?: Array<{ key?: string; text?: string }>;
  answer?: string[] | string;
  explanation?: string;
}

export async function generateAiQuestions(
  config: LlmConfig,
  lawId: string,
  lawTitle: string,
  category: CategoryId,
  articleId: string,
  articleNum: string,
  articleText: string,
): Promise<Question[]> {
  const raw = await callChatCompletion(
    config,
    [
      {
        role: 'system',
        content:
          '你是水利依法行政知识竞赛命题专家。请严格依据用户提供的法条原文，命制 2 道竞赛风格题目（1道情景/考点单选题 + 1道多选或判断题）。只输出合法 JSON 数组，不要包含 markdown 代码块或其他文字。格式示例：[{"type":"single","stem":"...","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"answer":["A"],"explanation":"..."}]。判断题 options 固定为 [{"key":"A","text":"正确"},{"key":"B","text":"错误"}]。',
      },
      {
        role: 'user',
        content: `法规：《${lawTitle}》${articleNum}\n原文：${articleText}`,
      },
    ],
    0.5,
  );

  // Strip optional ```json ... ``` fences
  const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const parsed = JSON.parse(jsonStr) as RawAiQuestion[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('AI 未返回有效题目数组');
  }

  const now = Date.now();
  const out: Question[] = [];
  parsed.forEach((item, idx) => {
    const qType = item.type === 'multiple' || item.type === 'judge' ? item.type : 'single';
    const stem = String(item.stem || '').trim();
    const options = (item.options || [])
      .filter((o) => o && o.key && o.text)
      .map((o) => ({ key: String(o.key).trim().toUpperCase(), text: String(o.text).trim() }));
    const ansArr = Array.isArray(item.answer)
      ? item.answer.map((a) => String(a).trim().toUpperCase())
      : String(item.answer || '')
          .toUpperCase()
          .replace(/[^A-D]/g, '')
          .split('')
          .filter(Boolean);

    if (!stem || options.length < 2 || ansArr.length === 0) return;

    out.push({
      id: `ai_${lawId}_${articleId}_${now}_${idx}`,
      type: qType,
      category,
      lawId,
      lawTitle,
      articleId,
      articleNum,
      stem,
      options,
      answer: [...new Set(ansArr)].sort(),
      explanation: String(item.explanation || `依据《${lawTitle}》${articleNum}原文。`),
      originalText: articleText,
      source: 'ai',
      bankName: `AI出题·${lawTitle}`,
      createdAt: now,
    });
  });

  if (out.length === 0) {
    throw new Error('未能解析出符合格式的题目，请重试');
  }
  return out;
}

export interface LawAiGenOptions {
  count: number;
  types: QuestionType[];
  customRequirement: string;
}

function buildRepresentativeExcerpts(lawDoc: LawDocument, maxChars = 5400): string {
  const articles = lawDoc.articles;
  if (articles.length === 0) return '';
  // Always include first 5 articles (macro principles / legislative purpose / core systems)
  const chosenIndices = new Set<number>();
  for (let i = 0; i < Math.min(5, articles.length); i++) chosenIndices.add(i);
  // Sample evenly across the rest of the statute
  const desiredSamples = Math.min(20, articles.length);
  const step = Math.max(1, Math.floor(articles.length / desiredSamples));
  for (let i = 5; i < articles.length; i += step) {
    chosenIndices.add(i);
  }
  const sorted = Array.from(chosenIndices).sort((a, b) => a - b);
  const parts: string[] = [];
  let totalLen = 0;
  for (const idx of sorted) {
    const a = articles[idx];
    const block = `${a.numText} ${a.text.replace(/\n+/g, ' ')}`;
    if (totalLen + block.length > maxChars && parts.length >= 6) break;
    parts.push(block);
    totalLen += block.length;
  }
  return parts.join('\n');
}

const TYPE_CN: Record<QuestionType, string> = {
  single: '单选(single)',
  multiple: '多选(multiple)',
  judge: '判断(judge)',
};

export async function generateAiQuestionsForLaw(
  config: LlmConfig,
  lawDoc: LawDocument,
  options: LawAiGenOptions,
): Promise<Question[]> {
  const count = Math.max(1, Math.min(10, Math.round(options.count)));
  const types = options.types.length > 0 ? options.types : (['single', 'multiple', 'judge'] as QuestionType[]);
  const excerpts = buildRepresentativeExcerpts(lawDoc);
  const reqText =
    options.customRequirement.trim() ||
    '兼顾总则核心原则/制度与实际水利执法案例；多选题干扰项必须与题干高度相关、具有强混淆性，严禁凑无关选项；题干须自洽独立可答，禁止出现“前款/本条第一款”等悬空指代。';

  const raw = await callChatCompletion(
    config,
    [
      {
        role: 'system',
        content: [
          `你是资深水利依法行政知识竞赛命题专家。请严格依据提供的《${lawDoc.shortTitle}》条文摘录，精确命制 ${count} 道高质量竞赛题。`,
          `题型范围：${types.map((t) => TYPE_CN[t]).join('、')}。`,
          `命题要求：${reqText}`,
          '输出格式：只输出合法 JSON 数组，不要包含 markdown 代码块或其他文字。每道题结构为：',
          '{"type":"single|multiple|judge","articleNum":"第X条","questionTag":"case|principle|standard","stem":"...","options":[{"key":"A","text":"..."},{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],"answer":["A"],"explanation":"详述依据与干扰项错因"}',
          '判断题 options 固定为 [{"key":"A","text":"正确"},{"key":"B","text":"错误"}]。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `法规全称：《${lawDoc.title}》\n条文摘录：\n${excerpts}`,
      },
    ],
    0.55,
  );

  const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const parsed = JSON.parse(jsonStr) as Array<RawAiQuestion & { articleNum?: string; questionTag?: string }>;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('AI 未返回有效题目数组');
  }

  const now = Date.now();
  const out: Question[] = [];
  parsed.forEach((item, idx) => {
    const qType = item.type === 'multiple' || item.type === 'judge' ? item.type : 'single';
    const stem = String(item.stem || '').trim();
    const options = (item.options || [])
      .filter((o) => o && o.key && o.text)
      .map((o) => ({ key: String(o.key).trim().toUpperCase(), text: String(o.text).trim() }));
    const ansArr = Array.isArray(item.answer)
      ? item.answer.map((a) => String(a).trim().toUpperCase())
      : String(item.answer || '')
          .toUpperCase()
          .replace(/[^A-D]/g, '')
          .split('')
          .filter(Boolean);

    if (!stem || options.length < 2 || ansArr.length === 0) return;

    const rawNum = String(item.articleNum || '').trim();
    const matchedArt = rawNum
      ? lawDoc.articles.find((a) => a.numText === rawNum || a.numText.includes(rawNum))
      : undefined;
    const tag =
      item.questionTag === 'case' || item.questionTag === 'principle' ? item.questionTag : 'standard';

    out.push({
      id: `ailaw_${lawDoc.id}_${now}_${idx}`,
      type: qType,
      category: lawDoc.category,
      lawId: lawDoc.id,
      lawTitle: lawDoc.shortTitle,
      isNew2026: lawDoc.isNew2026,
      lawWeight: lawDoc.weight,
      questionTag: tag,
      articleId: matchedArt?.id || '',
      articleNum: matchedArt?.numText || rawNum,
      stem,
      options,
      answer: [...new Set(ansArr)].sort(),
      explanation: String(item.explanation || `依据《${lawDoc.shortTitle}》${rawNum}原文。`),
      originalText: matchedArt?.text,
      source: 'ai',
      bankName: `AI定制·${lawDoc.shortTitle}`,
      createdAt: now,
    });
  });

  if (out.length === 0) {
    throw new Error('未能解析出符合格式的题目，请重试');
  }
  return out;
}
