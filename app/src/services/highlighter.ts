export type HighlightKind = 'plain' | 'deadline_fine' | 'modality' | 'authority';

export interface TextSegment {
  text: string;
  kind: HighlightKind;
}

const KEYWORD_RULES: Array<{ regex: RegExp; kind: Exclude<HighlightKind, 'plain'> }> = [
  {
    kind: 'deadline_fine',
    regex:
      /(?:[一二三四五六七八九十百千万零〇0-9]+(?:元|万元|亿元)以上[一二三四五六七八九十百千万零〇0-9]+(?:元|万元|亿元)以下|[一二三四五六七八九十0-9]+倍以上[一二三四五六七八九十0-9]+倍以下|百分之[一二三四五六七八九十百零〇]+(?:以上(?:百分之[一二三四五六七八九十百零〇]+)?以下|以上|以下)?|(?<![第条])[一二三四五六七八九十百0-9]+(?:个)?(?:工作日|日|个月|月|年)(?:以内|内|前)?)/g,
  },
  {
    kind: 'authority',
    regex:
      /(?:国务院水行政主管部门|国务院生态环境主管部门|国务院有关部门|流域管理机构|县级以上地方人民政府水行政主管部门|县级以上人民政府水行政主管部门|省级以上人民政府水行政主管部门|省、自治区、直辖市人民政府水行政主管部门|县级以上地方人民政府|省级以上人民政府|设区的市级以上人民政府)/g,
  },
  {
    kind: 'modality',
    regex: /(?:应当|必须|不得|严禁|禁止|责令|罚款|吊销|没收违法所得|追究刑事责任)/g,
  },
];

/** Split text into non-overlapping highlighted segments for legal study reading. */
export function splitHighlightSegments(text: string): TextSegment[] {
  if (!text) return [];
  const matches: Array<{ start: number; end: number; kind: Exclude<HighlightKind, 'plain'>; prio: number }> = [];
  KEYWORD_RULES.forEach((rule, prio) => {
    const re = new RegExp(rule.regex.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) break;
      // Ignore calendar years like "2020年"
      if (rule.kind === 'deadline_fine' && /^\d{4}年/.test(m[0])) continue;
      matches.push({ start: m.index, end: m.index + m[0].length, kind: rule.kind, prio });
    }
  });

  if (matches.length === 0) return [{ text, kind: 'plain' }];

  matches.sort((a, b) => a.start - b.start || a.prio - b.prio || b.end - a.end);

  const chosen: typeof matches = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start >= cursor) {
      chosen.push(m);
      cursor = m.end;
    }
  }

  const segments: TextSegment[] = [];
  let pos = 0;
  for (const c of chosen) {
    if (c.start > pos) {
      segments.push({ text: text.slice(pos, c.start), kind: 'plain' });
    }
    segments.push({ text: text.slice(c.start, c.end), kind: c.kind });
    pos = c.end;
  }
  if (pos < text.length) {
    segments.push({ text: text.slice(pos), kind: 'plain' });
  }
  return segments;
}
