import type { CategoryId, LlmConfig, Question } from '../types';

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
