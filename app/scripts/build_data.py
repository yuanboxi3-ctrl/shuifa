# -*- coding: utf-8 -*-
"""Offline compiler: parses 44 DOCX statutes into structured JSON, search chunks,
cloze flashcards, and 100% verbatim-grounded quiz questions.

Zero third-party dependencies (Python stdlib only).
Usage: python scripts/build_data.py --verify
"""

import argparse
import hashlib
import json
import random
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from catalog_config import CATEGORIES, LAW_CATALOG

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = Path(__file__).resolve().parents[1] / "public" / "data"

NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}

RE_PART = re.compile(r"^第[一二三四五六七八九十百千0-9]+编[\s　]*")
RE_SUBPART = re.compile(r"^第[一二三四五六七八九十百千0-9]+分编[\s　]*")
RE_CHAP = re.compile(r"^第[一二三四五六七八九十百千0-9]+章[\s　]*")
RE_SEC = re.compile(r"^第[一二三四五六七八九十百千0-9]+节[\s　]*")
RE_ART = re.compile(r"^(第[一二三四五六七八九十百千零〇0-9]+条(?:之[一二三四五六七八九十]+)?)[\s　]+(.*)")
RE_ENUM = re.compile(r"^（([一二三四五六七八九十百]+)）\s*(.+)")

CN_NUM_MAP = {"零": 0, "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
CN_UNIT_MAP = {"十": 10, "百": 100, "千": 1000}


def norm_ws(s: str) -> str:
    return re.sub(r"[\s　]+", "", s)


def cn_to_int(s: str) -> int:
    m = re.search(r"第([一二三四五六七八九十百千零〇0-9]+)条", s)
    if not m:
        return 0
    num_s = m.group(1)
    if num_s.isdigit():
        return int(num_s)
    total = 0
    cur = 0
    for ch in num_s:
        if ch in CN_NUM_MAP:
            cur = CN_NUM_MAP[ch]
        elif ch in CN_UNIT_MAP:
            unit = CN_UNIT_MAP[ch]
            if cur == 0:
                cur = 1
            total += cur * unit
            cur = 0
    return total + cur


def read_docx_paragraphs(path: Path) -> List[str]:
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    paras: List[str] = []
    for p in root.findall(".//w:p", NS):
        txt = "".join(t.text or "" for t in p.findall(".//w:t", NS)).strip()
        if txt:
            paras.append(txt)
    return paras


def is_heading(p: str) -> Optional[str]:
    if len(p) > 65:
        return None
    if RE_SUBPART.match(p):
        return "subpart"
    if RE_PART.match(p):
        return "part"
    if RE_CHAP.match(p):
        return "chapter"
    if RE_SEC.match(p):
        return "section"
    return None


def parse_law_docx(meta: dict) -> dict:
    path = REPO_ROOT / meta["file"]
    if not path.exists():
        raise FileNotFoundError(f"Missing DOCX file: {path}")
    paras = read_docx_paragraphs(path)
    if not paras:
        raise ValueError(f"Empty DOCX: {path}")

    title = paras[0]
    idx = 1
    notes: List[str] = []

    # Collect enactment/revision note paragraphs (usually wrapped in parentheses)
    while idx < len(paras) and idx < 8:
        p = paras[idx]
        p_norm = norm_ws(p)
        if p_norm == "目录":
            break
        if p_norm in ("序言", "总纲"):
            break
        if is_heading(p) or RE_ART.match(p):
            break
        if p.startswith(("（", "(")) or p.endswith(("）", ")")) or "通过" in p or "公布" in p or "修订" in p or "发布" in p or "印发" in p:
            notes.append(p)
            idx += 1
        elif meta["id"] == "lianjiezilv":
            # Preamble paragraph of 廉洁自律准则
            break
        else:
            break

    # Skip TOC block cleanly if present
    if idx < len(paras) and norm_ws(paras[idx]) == "目录":
        idx += 1
        if idx < len(paras):
            first_toc_norm = norm_ws(paras[idx])
            j = idx + 1
            found_body = False
            while j < len(paras):
                if norm_ws(paras[j]) == first_toc_norm:
                    idx = j
                    found_body = True
                    break
                j += 1
            if not found_body:
                # Fallback: jump to first article or preamble heading
                for k in range(idx, len(paras)):
                    if RE_ART.match(paras[k]):
                        idx = k
                        break

    # Parse preamble, headings, and articles
    preamble: List[str] = []
    toc: List[dict] = []
    articles: List[dict] = []

    cur_part = ""
    cur_subpart = ""
    cur_chapter = ""
    cur_section = ""
    cur_sub_note = ""  # For 廉洁自律准则 subheadings

    seen_first_article = False
    toc_counter = 0

    for p in paras[idx:]:
        p_norm = norm_ws(p)
        if p_norm in ("序言", "总纲"):
            preamble.append(p)
            continue

        h_level = is_heading(p)
        if h_level:
            toc_counter += 1
            # Clean redundant fullwidth spaces in heading title for display
            clean_title = re.sub(r"[\s　]+", " ", p).strip()
            toc_id = f"t{toc_counter}"
            if h_level == "part":
                cur_part = clean_title
                cur_subpart = ""
                cur_chapter = ""
                cur_section = ""
            elif h_level == "subpart":
                cur_subpart = clean_title
                cur_chapter = ""
                cur_section = ""
            elif h_level == "chapter":
                cur_chapter = clean_title
                cur_section = ""
            elif h_level == "section":
                cur_section = clean_title
            toc.append({
                "id": toc_id,
                "level": h_level,
                "title": clean_title,
                "firstArticleIndex": len(articles),
            })
            continue

        m_art = RE_ART.match(p)
        if m_art:
            seen_first_article = True
            num_text = m_art.group(1)
            body = m_art.group(2).strip()
            art_idx = len(articles) + 1
            art_obj = {
                "id": f"a{art_idx}",
                "num": cn_to_int(num_text),
                "numText": num_text,
                "text": body,
            }
            if cur_part:
                art_obj["part"] = cur_part
            if cur_subpart:
                art_obj["subpart"] = cur_subpart
            if cur_chapter:
                art_obj["chapter"] = cur_chapter
            if cur_section:
                art_obj["section"] = cur_section
            elif cur_sub_note:
                art_obj["chapter"] = cur_sub_note
            articles.append(art_obj)
            continue

        if not seen_first_article:
            # Handle 廉洁自律准则 subheading right before article 1
            if meta["id"] == "lianjiezilv" and p in ("党员廉洁自律规范", "党员领导干部廉洁自律规范"):
                cur_sub_note = p
                toc_counter += 1
                toc.append({
                    "id": f"t{toc_counter}",
                    "level": "chapter",
                    "title": p,
                    "firstArticleIndex": len(articles),
                })
            else:
                preamble.append(p)
        else:
            # Special subheading in 廉洁自律准则 between article 4 and 5
            if meta["id"] == "lianjiezilv" and p in ("党员廉洁自律规范", "党员领导干部廉洁自律规范"):
                cur_sub_note = p
                toc_counter += 1
                toc.append({
                    "id": f"t{toc_counter}",
                    "level": "chapter",
                    "title": p,
                    "firstArticleIndex": len(articles),
                })
                continue
            # Continuation paragraph of current article
            if articles:
                articles[-1]["text"] += "\n" + p

    # Clean TOC entries: attach target articleId if valid
    for entry in toc:
        ai = entry["firstArticleIndex"]
        if ai < len(articles):
            entry["articleId"] = articles[ai]["id"]
        else:
            entry["articleId"] = articles[-1]["id"] if articles else "a1"

    char_count = sum(len(a["text"]) + len(a["numText"]) for a in articles) + sum(len(x) for x in preamble)

    return {
        "id": meta["id"],
        "title": title,
        "shortTitle": meta["shortTitle"],
        "category": meta["category"],
        "revisionDate": meta["revisionDate"],
        "isNew2026": meta["isNew2026"],
        "priority": meta["priority"],
        "note": "\n".join(notes),
        "preamble": preamble,
        "toc": toc,
        "articles": articles,
        "articleCount": len(articles),
        "charCount": char_count,
    }


# ---------------------------------------------------------------------------
# Cloze & Question Generation Patterns (100% grounded in source articles)
# ---------------------------------------------------------------------------

RE_FINE_RANGE = re.compile(
    r"(?:处|罚款|处以)?((?:[一二三四五六七八九十百千万零〇0-9]+(?:元|万元|亿元))以上(?:[一二三四五六七八九十百千万零〇0-9]+(?:元|万元|亿元))以下)"
)
RE_FINE_MULT = re.compile(
    r"((?:违法所得|应缴(?:水资源费|规费|税款)?|合同价款|工程价款|损失|罚款)?[一二三四五六七八九十0-9]+倍以上[一二三四五六七八九十0-9]+倍以下)"
)
RE_PCT_RANGE = re.compile(
    r"(百分之[一二三四五六七八九十百零〇]+(?:以上(?:百分之[一二三四五六七八九十百零〇]+)?以下|以上|以下)?)"
)
RE_DEADLINE = re.compile(
    r"(?<![第条])((?:[一二三四五六七八九十百0-9]+(?:个)?(?:工作日|日|个月|月|年))(?:以内|内|前|以上[一二三四五六七八九十百0-9]+(?:个)?(?:工作日|日|个月|月|年)以下)?)"
)
RE_AUTHORITY = re.compile(
    r"(国务院水行政主管部门|国务院生态环境主管部门|国务院有关部门|流域管理机构|县级以上地方人民政府水行政主管部门|县级以上人民政府水行政主管部门|省级以上人民政府水行政主管部门|省、自治区、直辖市人民政府水行政主管部门|县级以上地方人民政府|省级以上人民政府|设区的市级以上人民政府|国家水行政主管部门)"
)
RE_MODALITY_PHRASE = re.compile(
    r"(应当|必须|不得|禁止)([^，。；\n]{4,24})"
)

DEADLINE_POOL = [
    "五日内", "七日内", "十日内", "十五日内", "二十日内", "三十日内",
    "四十五日内", "六十日内", "九十日内", "三个月内", "六个月内", "一年内",
    "五个工作日内", "七个工作日内", "十个工作日内", "十五个工作日内", "二十个工作日内", "三十个工作日内",
    "三十日", "六十日", "九十日", "十五日", "十日", "七日", "三个月", "六个月", "一年", "两年", "三年", "五年",
]

FINE_RANGE_POOL = [
    "五千元以上二万元以下",
    "五千元以上五万元以下",
    "一万元以上三万元以下",
    "一万元以上五万元以下",
    "一万元以上十万元以下",
    "二万元以上五万元以下",
    "二万元以上十万元以下",
    "二万元以上二十万元以下",
    "三万元以上十万元以下",
    "三万元以上十五万元以下",
    "五万元以上十万元以下",
    "五万元以上二十万元以下",
    "五万元以上五十万元以下",
    "十万元以上三十万元以下",
    "十万元以上五十万元以下",
    "十万元以上一百万元以下",
    "二十万元以上五十万元以下",
    "二十万元以上一百万元以下",
    "五十万元以上一百万元以下",
    "五十万元以上二百万元以下",
]

MULT_POOL = [
    "一倍以上三倍以下",
    "一倍以上五倍以下",
    "二倍以上五倍以下",
    "二倍以上十倍以下",
    "三倍以上五倍以下",
    "三倍以上十倍以下",
    "五倍以上十倍以下",
]

PCT_POOL = [
    "百分之五", "百分之十", "百分之十五", "百分之二十", "百分之三十",
    "百分之五十", "百分之六十", "百分之七十", "百分之八十",
    "百分之一以上百分之五以下", "百分之二以上百分之十以下",
    "百分之五以上百分之十以下", "百分之五以上百分之二十以下",
    "百分之十以上百分之二十以下", "百分之十以上百分之三十以下",
    "百分之二十以上百分之五十以下",
]

AUTHORITY_POOL = [
    "国务院水行政主管部门",
    "国务院生态环境主管部门",
    "流域管理机构",
    "县级以上人民政府水行政主管部门",
    "县级以上地方人民政府水行政主管部门",
    "省级以上人民政府水行政主管部门",
    "省、自治区、直辖市人民政府水行政主管部门",
    "县级以上地方人民政府",
    "省级以上人民政府",
    "设区的市级以上人民政府",
]

DEADLINE_SWAP = {
    "三日": "五日", "五日": "七日", "七日": "十日", "十日": "十五日",
    "十五日": "三十日", "二十日": "三十日", "三十日": "六十日",
    "四十五日": "六十日", "六十日": "九十日", "九十日": "六十日",
    "三个工作日": "五个工作日", "五个工作日": "十个工作日",
    "七个工作日": "十五个工作日", "十个工作日": "二十个工作日",
    "十五个工作日": "三十个工作日", "二十个工作日": "三十个工作日",
    "三个月": "六个月", "六个月": "一年", "一年": "二年",
    "二年": "三年", "三年": "五年", "五年": "十年",
}

AUTHORITY_SWAP = {
    "县级以上地方人民政府水行政主管部门": "省级以上人民政府水行政主管部门",
    "县级以上人民政府水行政主管部门": "国务院水行政主管部门",
    "县级以上地方人民政府": "省级以上人民政府",
    "省级以上人民政府水行政主管部门": "县级以上人民政府水行政主管部门",
    "国务院水行政主管部门": "省级人民政府水行政主管部门",
    "设区的市级以上人民政府": "县级以上人民政府",
}


def pick_distractors(correct: str, pool: List[str], rng: random.Random, count: int = 3) -> List[str]:
    norm_c = norm_ws(correct)
    # Prefer similar style (e.g. ending with 内 vs without 内, 工作日 vs 日)
    want_inner = correct.endswith("内")
    want_workday = "工作日" in correct
    candidates = [x for x in pool if norm_ws(x) != norm_c and norm_c not in norm_ws(x) and norm_ws(x) not in norm_c]
    styled = [x for x in candidates if (x.endswith("内") == want_inner) and (("工作日" in x) == want_workday)]
    if len(styled) >= count:
        candidates = styled
    rng.shuffle(candidates)
    out = []
    seen = {norm_c}
    for c in candidates:
        nc = norm_ws(c)
        if nc not in seen:
            seen.add(nc)
            out.append(c)
        if len(out) >= count:
            break
    # Fallback pad if still short
    if len(out) < count:
        for c in pool:
            nc = norm_ws(c)
            if nc not in seen:
                seen.add(nc)
                out.append(c)
            if len(out) >= count:
                break
    return out


def make_stable_id(prefix: str, *parts: str) -> str:
    h = hashlib.md5("|".join(parts).encode("utf-8")).hexdigest()[:10]
    return f"{prefix}_{h}"


RE_DANGLING_REF = re.compile(
    r"(前款|前两款|前几款|前项|前两项|前条|本款|本条第[一二三四五六七八九十]+款|第[一二三四五六七八九十]+款|"
    r"本(?:法|条例|办法|规定)第[一二三四五六七八九十百千]+条|"
    r"上述(?:规定|行为|情形|措施|人员|单位|事项|情况|条款|职责|要求)?|"
    r"依照前|违反前|根据前|有前款|本条前)"
)
RE_ORPHAN_START = re.compile(
    r"^(?:……|拒不改正|逾期不改正|逾期未|情节严重|情节特别严重|情节较轻|未改正|经责令|经警告|"
    r"造成严重后果|造成损失|构成犯罪|尚不构成犯罪|但是|但|同时|此外|另外|或者|并且|其中|"
    r"因此|据此|该|其|有下列|下列|除下列|本条|前款|前项|前条|本款|违反前|依照前|根据前)"
)
RE_UNRESOLVED_LIST = re.compile(
    r"(有下列|下列行为|下列情形|下列事项|下列措施|下列之一|下列职责|下列条件|下列规定|（一）|\(一\))"
)


def is_self_contained(text: str, allow_list: bool = False) -> bool:
    """Return True only if a clause/lead can be understood standalone without missing context."""
    s = text.strip()
    if not s:
        return False
    if "……" in s:
        return False
    if RE_DANGLING_REF.search(s):
        return False
    if not allow_list:
        if RE_ORPHAN_START.match(s):
            return False
        if RE_UNRESOLVED_LIST.search(s):
            return False
        if s.endswith(("：", ":", "：。", ":。")):
            return False
    return True


def extract_complete_sentence_around(
    text: str,
    start: int,
    end: int,
    max_len: int = 200,
) -> Optional[Tuple[str, int, int]]:
    """Extract a COMPLETE sentence bounded strictly by full-stop '。' (never ';' or '……').

    Keeping semicolons intact ensures clauses like '未……责令改正；拒不改正的，处……罚款'
    retain the violation subject before the semicolon. Returns None if too long.
    """
    flat = text.replace("\n", " ")
    left = flat.rfind("。", 0, start)
    left = 0 if left == -1 else left + 1
    right_dot = flat.find("。", end)
    right = (right_dot + 1) if right_dot != -1 else len(flat)
    raw = flat[left:right]
    leading_ws = len(raw) - len(raw.lstrip())
    snippet = raw.strip()
    if len(snippet) > max_len:
        return None
    adj_start = start - left - leading_ws
    adj_end = end - left - leading_ws
    if adj_start < 0 or adj_end > len(snippet):
        return None
    return snippet, adj_start, adj_end


def extract_cloze_spans(text: str) -> List[dict]:
    """Find non-overlapping high-value cloze spans in a snippet."""
    matches = []
    for m in RE_FINE_RANGE.finditer(text):
        s, e = m.span(1)
        matches.append((s, e, "fine", m.group(1)))
    for m in RE_FINE_MULT.finditer(text):
        s, e = m.span(1)
        if len(m.group(1)) <= 16:
            matches.append((s, e, "fine", m.group(1)))
    for m in RE_PCT_RANGE.finditer(text):
        s, e = m.span(1)
        if len(m.group(1)) >= 4:
            matches.append((s, e, "fine", m.group(1)))
    for m in RE_DEADLINE.finditer(text):
        s, e = m.span(1)
        val = m.group(1)
        # Exclude weird noise like "一条", "1998年"
        if re.search(r"\d{4}年", val):
            continue
        if val in ("一个月", "一年", "一月"):
            continue
        matches.append((s, e, "deadline", val))
    for m in RE_AUTHORITY.finditer(text):
        s, e = m.span(1)
        matches.append((s, e, "authority", m.group(1)))
    # Sort by priority (fine > deadline > authority) then start
    prio = {"fine": 0, "deadline": 1, "authority": 2}
    matches.sort(key=lambda x: (prio.get(x[2], 9), x[0]))
    selected = []
    used = []
    for s, e, kind, val in matches:
        if any(not (e <= us or s >= ue) for us, ue in used):
            continue
        used.append((s, e))
        selected.append({"start": s, "end": e, "type": kind, "answer": val})
        if len(selected) >= 3:
            break
    # Fallback to modality span if none matched
    if not selected:
        m = RE_MODALITY_PHRASE.search(text)
        if m:
            s, e = m.span(1)
            selected.append({"start": s, "end": e, "type": "modality", "answer": m.group(1)})
    selected.sort(key=lambda x: x["start"])
    return selected


def build_flashcards(laws: List[dict], rng: random.Random) -> List[dict]:
    """Generate ~2,000-2,300 balanced high-value cloze flashcards across all 44 laws."""
    all_cards: List[dict] = []
    for law in laws:
        law_cap = 160 if law["category"] == "major_codes" else (75 if law["isNew2026"] else 52)
        if law["id"] == "shuifa":
            law_cap = 95
        elif law["category"] == "admin_general" and law["priority"] >= 92:
            law_cap = 70
        elif law["id"] == "lianjiezilv":
            law_cap = 8

        candidates: List[dict] = []
        for art in law["articles"]:
            text = art["text"].replace("\n", " ").strip()
            if len(text) < 16:
                continue
            # Scan candidate matches in priority order and pick the first self-contained full sentence
            picked_snippet = None
            for pat in (RE_FINE_RANGE, RE_FINE_MULT, RE_DEADLINE, RE_AUTHORITY, RE_PCT_RANGE, RE_MODALITY_PHRASE):
                for m in pat.finditer(text):
                    if re.match(r"^\d{4}年", m.group(0)):
                        continue
                    ext = extract_complete_sentence_around(text, m.start(), m.end(), max_len=200)
                    if not ext:
                        continue
                    cand_snip, _, _ = ext
                    if not is_self_contained(cand_snip, allow_list=False):
                        continue
                    picked_snippet = cand_snip
                    break
                if picked_snippet:
                    break
            if not picked_snippet:
                continue
            snippet = picked_snippet
            spans = extract_cloze_spans(snippet)
            if not spans:
                continue
            primary_type = spans[0]["type"]
            # Score higher for fine/deadline/authority
            score = {"fine": 4, "deadline": 4, "authority": 3, "modality": 1}.get(primary_type, 1)
            if len(spans) >= 2:
                score += 1
            if "应当" in snippet or "不得" in snippet or "罚款" in snippet:
                score += 0.5
            candidates.append({
                "id": make_stable_id("fc", law["id"], art["id"]),
                "lawId": law["id"],
                "lawTitle": law["shortTitle"],
                "category": law["category"],
                "isNew2026": law["isNew2026"],
                "articleId": art["id"],
                "articleNum": art["numText"],
                "tag": primary_type,
                "text": snippet,
                "spans": spans,
                "_score": score + rng.random() * 0.4,
            })

        candidates.sort(key=lambda c: -c["_score"])
        for c in candidates[:law_cap]:
            c.pop("_score", None)
            all_cards.append(c)

    # Sort nicely by category priority then law
    return all_cards


def build_questions(laws: List[dict], rng: random.Random) -> List[dict]:
    """Generate ~1,600-2,000 verbatim-grounded single/multiple/judge questions across all 44 laws."""
    # Gather category-grouped enum items pool for realistic multiple-choice distractors
    enum_pool_by_cat: Dict[str, List[Tuple[str, str, str]]] = {}
    for law in laws:
        cat = law["category"]
        enum_pool_by_cat.setdefault(cat, [])
        for art in law["articles"]:
            lines = [ln.strip() for ln in art["text"].split("\n") if ln.strip()]
            enum_items = []
            for ln in lines:
                m = RE_ENUM.match(ln)
                if m:
                    item_txt = re.sub(r"[；。；;]+$", "", m.group(2).strip())
                    if 6 <= len(item_txt) <= 44 and not item_txt.startswith("其他"):
                        enum_items.append(item_txt)
            if len(enum_items) >= 3:
                for it in enum_items:
                    enum_pool_by_cat[cat].append((law["id"], art["id"], it))

    questions: List[dict] = []

    for law in laws:
        cat = law["category"]
        if cat == "major_codes":
            target_single, target_multi, target_judge = 55, 28, 36
        elif law["id"] == "shuifa":
            target_single, target_multi, target_judge = 42, 20, 28
        elif law["isNew2026"]:
            target_single, target_multi, target_judge = 30, 14, 20
        elif cat == "admin_general" and law["priority"] >= 92:
            target_single, target_multi, target_judge = 30, 15, 20
        elif law["id"] == "lianjiezilv":
            target_single, target_multi, target_judge = 2, 0, 6
        else:
            target_single, target_multi, target_judge = 22, 11, 16

        single_q: List[dict] = []
        multi_q: List[dict] = []
        judge_q: List[dict] = []

        # Shuffle articles deterministically so questions spread across chapters
        arts = list(law["articles"])
        rng.shuffle(arts)

        # 1) Single-choice cloze questions (strictly self-contained full sentences)
        for art in arts:
            if len(single_q) >= target_single:
                break
            flat = art["text"].replace("\n", " ").strip()
            if len(flat) < 20:
                continue

            match_specs = [
                ("fine", RE_FINE_RANGE, FINE_RANGE_POOL, lambda v: len(v) <= 18),
                ("deadline", RE_DEADLINE, DEADLINE_POOL, lambda v: not re.search(r"\d{4}年", v) and v not in ("一个月", "一年", "一月")),
                ("mult", RE_FINE_MULT, MULT_POOL, lambda v: len(v) <= 14),
                ("pct", RE_PCT_RANGE, PCT_POOL, lambda v: 4 <= len(v) <= 18),
                ("authority", RE_AUTHORITY, AUTHORITY_POOL, lambda _v: True),
            ]

            chosen = None
            for q_kind, pat, pool, pred in match_specs:
                for m in pat.finditer(flat):
                    val = m.group(1)
                    if not pred(val):
                        continue
                    ext = extract_complete_sentence_around(flat, m.start(1), m.end(1), max_len=200)
                    if not ext:
                        continue
                    snippet, s, e = ext
                    if not is_self_contained(snippet, allow_list=False):
                        continue
                    chosen = (q_kind, val, pool, snippet, s, e)
                    break
                if chosen:
                    break

            if not chosen:
                continue

            _, target_val, pool, snippet, s, e = chosen
            distractors = pick_distractors(target_val, pool, rng, 3)
            if len(distractors) < 3:
                continue

            blanked = snippet[:s] + "（　　）" + snippet[e:]
            stem = f"根据《{law['shortTitle']}》{art['numText']}规定：{blanked}"

            raw_opts = [target_val] + distractors
            rng.shuffle(raw_opts)
            keys = ["A", "B", "C", "D"]
            options = [{"key": keys[i], "text": raw_opts[i]} for i in range(4)]
            correct_key = keys[raw_opts.index(target_val)]

            single_q.append({
                "id": make_stable_id("qs", law["id"], art["id"], target_val),
                "type": "single",
                "category": cat,
                "lawId": law["id"],
                "lawTitle": law["shortTitle"],
                "isNew2026": law["isNew2026"],
                "articleId": art["id"],
                "articleNum": art["numText"],
                "stem": stem,
                "options": options,
                "answer": [correct_key],
                "explanation": f"正确答案：{correct_key}（{target_val}）。依据《{law['shortTitle']}》{art['numText']}原文：{snippet}",
                "originalText": snippet,
                "source": "builtin",
            })

        # Fallback single-choice for tiny laws (e.g. 廉洁自律准则 / laws with few numbers)
        if len(single_q) < min(target_single, 4):
            for art in arts:
                if len(single_q) >= min(target_single, 4):
                    break
                flat = art["text"].replace("\n", " ").strip()
                m_mod = RE_MODALITY_PHRASE.search(flat)
                if not m_mod:
                    continue
                target_val = m_mod.group(1)
                mod_pool = ["应当", "可以", "不得", "严禁", "禁止", "必须", "有权"]
                distractors = pick_distractors(target_val, mod_pool, rng, 3)
                ext = extract_complete_sentence_around(flat, m_mod.start(1), m_mod.end(1), max_len=180)
                if not ext:
                    continue
                snippet, s, e = ext
                if not is_self_contained(snippet, allow_list=False):
                    continue
                blanked = snippet[:s] + "（　　）" + snippet[e:]
                stem = f"根据《{law['shortTitle']}》{art['numText']}规定：{blanked}"
                raw_opts = [target_val] + distractors
                rng.shuffle(raw_opts)
                keys = ["A", "B", "C", "D"]
                options = [{"key": keys[i], "text": raw_opts[i]} for i in range(4)]
                correct_key = keys[raw_opts.index(target_val)]
                single_q.append({
                    "id": make_stable_id("qsm", law["id"], art["id"]),
                    "type": "single",
                    "category": cat,
                    "lawId": law["id"],
                    "lawTitle": law["shortTitle"],
                    "isNew2026": law["isNew2026"],
                    "articleId": art["id"],
                    "articleNum": art["numText"],
                    "stem": stem,
                    "options": options,
                    "answer": [correct_key],
                    "explanation": f"正确答案：{correct_key}（{target_val}）。依据《{law['shortTitle']}》{art['numText']}原文：{snippet}",
                    "originalText": snippet,
                    "source": "builtin",
                })

        # 2) Multiple-choice from enumerated （一）（二）（三） articles
        cat_enum_pool = enum_pool_by_cat.get(cat, [])
        for art in arts:
            if len(multi_q) >= target_multi:
                break
            lines = [ln.strip() for ln in art["text"].split("\n") if ln.strip()]
            lead = ""
            enum_items = []
            for ln in lines:
                m = RE_ENUM.match(ln)
                if m:
                    item_txt = re.sub(r"[；。；;]+$", "", m.group(2).strip())
                    if 6 <= len(item_txt) <= 44 and not item_txt.startswith("其他"):
                        enum_items.append(item_txt)
                elif not enum_items and not lead and 8 <= len(ln) <= 95:
                    lead = re.sub(r"[：:；。]+$", "", ln)
            if not lead or len(enum_items) < 3:
                continue
            if not is_self_contained(lead, allow_list=True):
                continue
            # Ensure unique items
            uniq_items = list(dict.fromkeys(enum_items))
            if len(uniq_items) < 3:
                continue

            # 70% chance: 3 correct + 1 distractor; 30% chance (if >=4): 4 all correct
            use_all_four = len(uniq_items) >= 4 and rng.random() < 0.30
            if use_all_four:
                chosen_correct = rng.sample(uniq_items, 4)
                opt_tuples = [(x, True) for x in chosen_correct]
            else:
                chosen_correct = rng.sample(uniq_items, 3)
                # Pick 1 distractor from another law/article in same category
                distractor = None
                for _ in range(30):
                    dl_id, da_id, dt = rng.choice(cat_enum_pool)
                    if dl_id != law["id"] and dt not in uniq_items and all(dt[:4] != c[:4] for c in chosen_correct):
                        distractor = dt
                        break
                if not distractor:
                    continue
                opt_tuples = [(x, True) for x in chosen_correct] + [(distractor, False)]

            rng.shuffle(opt_tuples)
            keys = ["A", "B", "C", "D"]
            options = [{"key": keys[i], "text": opt_tuples[i][0]} for i in range(4)]
            ans_keys = sorted([keys[i] for i in range(4) if opt_tuples[i][1]])
            if len(ans_keys) < 2:
                continue
            ans_str = "、".join(ans_keys)
            clean_lead = re.sub(r"(?:下列|以下)(?:[^，。：]{0,8})$", "", lead).strip("，、 ")
            if len(clean_lead) < len(lead):
                stem = f"（多选）根据《{law['shortTitle']}》{art['numText']}规定，{lead}，符合原文的有（　　）。"
            else:
                stem = f"（多选）根据《{law['shortTitle']}》{art['numText']}规定，{lead}，包括下列哪些？（　　）"
            multi_q.append({
                "id": make_stable_id("qm", law["id"], art["id"]),
                "type": "multiple",
                "category": cat,
                "lawId": law["id"],
                "lawTitle": law["shortTitle"],
                "isNew2026": law["isNew2026"],
                "articleId": art["id"],
                "articleNum": art["numText"],
                "stem": stem,
                "options": options,
                "answer": ans_keys,
                "explanation": f"正确答案：{ans_str}。依据《{law['shortTitle']}》{art['numText']}原文。",
                "originalText": art["text"],
                "source": "builtin",
            })

        # 3) Judge (True/False) questions: 50% clean true, 50% single-point mutated false
        judge_candidates = []
        for art in arts:
            flat = art["text"].replace("\n", " ").strip()
            # Find first self-contained full sentence in the article
            for raw_sent in flat.split("。"):
                s_clean = raw_sent.strip()
                if not (16 <= len(s_clean) <= 135):
                    continue
                sent = s_clean + "。"
                if sent.startswith(("（", "本法所称", "本条例所称", "本办法所称")):
                    continue
                if not is_self_contained(sent, allow_list=False):
                    continue
                judge_candidates.append((art, sent))
                break

        # Try mutating candidate sentences first so we get ~50% false / ~50% true
        false_pool: List[Tuple[dict, str, str, str]] = []
        true_pool: List[Tuple[dict, str]] = []
        for art, sent in judge_candidates:
            mutated = None
            reason = ""
            for orig_dl, fake_dl in DEADLINE_SWAP.items():
                if orig_dl in sent and not re.search(r"\d{4}年", sent):
                    mutated = sent.replace(orig_dl, fake_dl, 1)
                    reason = f"法定期限错误，将原文“{orig_dl}”篡改为“{fake_dl}”"
                    break
            if not mutated:
                for orig_au, fake_au in AUTHORITY_SWAP.items():
                    if orig_au in sent:
                        mutated = sent.replace(orig_au, fake_au, 1)
                        reason = f"主管/执法机关层级错误，将原文“{orig_au}”篡改为“{fake_au}”"
                        break
            if not mutated:
                if "应当" in sent:
                    mutated = sent.replace("应当", "可以", 1)
                    reason = "义务性质错误，将强制性规定“应当”篡改为“可以”"
                elif "不得" in sent:
                    mutated = sent.replace("不得", "可以", 1)
                    reason = "禁止性规定错误，将“不得”篡改为“可以”"
                elif "禁止" in sent:
                    mutated = sent.replace("禁止", "允许", 1)
                    reason = "禁止性规定错误，将“禁止”篡改为“允许”"
                elif "必须" in sent:
                    mutated = sent.replace("必须", "无需", 1)
                    reason = "强制性要求错误，将“必须”篡改为“无需”"
                elif "坚持" in sent and law["id"] == "lianjiezilv":
                    mutated = sent.replace("坚持", "摒弃", 1)
                    reason = "表述与原文准则相反"
            if mutated:
                false_pool.append((art, sent, mutated, reason))
            else:
                true_pool.append((art, sent))

        target_false = target_judge // 2
        target_true = target_judge - target_false

        chosen_false = false_pool[:target_false]
        # Remaining mutable sentences can still serve as clean true items if true_pool is short
        spare_true = [(a, s) for a, s, _, _ in false_pool[target_false:]]
        chosen_true = (true_pool + spare_true)[:target_true]
        # If false_pool was smaller than target_false, top up true items up to target_judge
        if len(chosen_false) + len(chosen_true) < target_judge:
            used_ids = {a["id"] for a, _, _, _ in chosen_false} | {a["id"] for a, _ in chosen_true}
            for a, s in true_pool + spare_true:
                if a["id"] not in used_ids:
                    chosen_true.append((a, s))
                    used_ids.add(a["id"])
                    if len(chosen_false) + len(chosen_true) >= target_judge:
                        break

        for art, sent, mutated, reason in chosen_false:
            expl = f"判断：错误。{reason}。\n原文（《{law['shortTitle']}》{art['numText']}）：{sent}"
            judge_q.append({
                "id": make_stable_id("qj", law["id"], art["id"], "F"),
                "type": "judge",
                "category": cat,
                "lawId": law["id"],
                "lawTitle": law["shortTitle"],
                "isNew2026": law["isNew2026"],
                "articleId": art["id"],
                "articleNum": art["numText"],
                "stem": f"（判断）依据《{law['shortTitle']}》规定：{mutated}",
                "options": [{"key": "A", "text": "正确"}, {"key": "B", "text": "错误"}],
                "answer": ["B"],
                "explanation": expl,
                "originalText": sent,
                "source": "builtin",
            })

        for art, sent in chosen_true:
            expl = f"判断：正确。表述符合《{law['shortTitle']}》{art['numText']}原文：{sent}"
            judge_q.append({
                "id": make_stable_id("qj", law["id"], art["id"], "T"),
                "type": "judge",
                "category": cat,
                "lawId": law["id"],
                "lawTitle": law["shortTitle"],
                "isNew2026": law["isNew2026"],
                "articleId": art["id"],
                "articleNum": art["numText"],
                "stem": f"（判断）依据《{law['shortTitle']}》规定：{sent}",
                "options": [{"key": "A", "text": "正确"}, {"key": "B", "text": "错误"}],
                "answer": ["A"],
                "explanation": expl,
                "originalText": sent,
                "source": "builtin",
            })

        questions.extend(single_q)
        questions.extend(multi_q)
        questions.extend(judge_q)

    return questions


def verify_outputs(manifest: dict, laws: List[dict], questions: List[dict], flashcards: List[dict]) -> None:
    errors = []
    if len(laws) != 44:
        errors.append(f"Expected 44 laws, got {len(laws)}")
    total_articles = sum(l["articleCount"] for l in laws)
    if total_articles != 5160:
        errors.append(f"Expected 5160 total articles, got {total_articles}")

    by_id = {l["id"]: l for l in laws}
    if by_id["minfadian"]["articleCount"] != 1260:
        errors.append(f"民法典 articles expected 1260, got {by_id['minfadian']['articleCount']}")
    if sum(1 for t in by_id["minfadian"]["toc"] if t["level"] == "part") != 7:
        errors.append(f"民法典 parts expected 7, got {sum(1 for t in by_id['minfadian']['toc'] if t['level'] == 'part')}")
    if by_id["shengtaifadian"]["articleCount"] != 1242:
        errors.append(f"生态环境法典 articles expected 1242, got {by_id['shengtaifadian']['articleCount']}")
    if sum(1 for t in by_id["shengtaifadian"]["toc"] if t["level"] == "part") != 5:
        errors.append(f"生态环境法典 parts expected 5, got {sum(1 for t in by_id['shengtaifadian']['toc'] if t['level'] == 'part')}")
    if not by_id["xianfa"]["preamble"] or by_id["xianfa"]["articleCount"] != 143:
        errors.append("宪法 preamble or article count check failed")
    if not by_id["dangzhang"]["preamble"] or by_id["dangzhang"]["articleCount"] != 55:
        errors.append("党章 preamble or article count check failed")
    if not by_id["lianjiezilv"]["preamble"] or by_id["lianjiezilv"]["articleCount"] != 8:
        errors.append("廉洁自律准则 preamble or article count check failed")

    # Verify questions
    if len(questions) < 1500:
        errors.append(f"Expected >= 1500 questions, got {len(questions)}")
    q_laws = {q["lawId"] for q in questions}
    missing_q_laws = set(by_id.keys()) - q_laws
    if missing_q_laws:
        errors.append(f"Laws missing questions: {sorted(missing_q_laws)}")

    q_ids = set()
    for q in questions:
        if q["id"] in q_ids:
            errors.append(f"Duplicate question id: {q['id']}")
        q_ids.add(q["id"])
        if q["lawId"] not in by_id:
            errors.append(f"Question references unknown lawId: {q['lawId']}")
        opt_keys = {o["key"] for o in q["options"]}
        opt_texts = [norm_ws(o["text"]) for o in q["options"]]
        if len(opt_texts) != len(set(opt_texts)):
            errors.append(f"Duplicate option text in {q['id']}: {opt_texts}")
        if not q["answer"] or any(a not in opt_keys for a in q["answer"]):
            errors.append(f"Invalid answer keys in {q['id']}: {q['answer']} vs {opt_keys}")
        stem_body = q["stem"].split("规定：", 1)[-1] if "规定：" in q["stem"] else (q["stem"].split("规定，", 1)[-1] if "规定，" in q["stem"] else q["stem"])
        if not is_self_contained(stem_body, allow_list=(q["type"] == "multiple")):
            errors.append(f"Non-self-contained stem in {q['id']} ({q['type']} {q['lawTitle']} {q['articleNum']}): {stem_body[:60]}")

    # Verify flashcards
    if len(flashcards) < 1800:
        errors.append(f"Expected >= 1800 flashcards, got {len(flashcards)}")
    for fc in flashcards:
        if fc["lawId"] not in by_id:
            errors.append(f"Flashcard references unknown lawId: {fc['lawId']}")
        if not fc["spans"]:
            errors.append(f"Flashcard has no spans: {fc['id']}")
        if not is_self_contained(fc["text"], allow_list=False):
            errors.append(f"Non-self-contained flashcard {fc['id']}: {fc['text'][:60]}")
        for sp in fc["spans"]:
            if fc["text"][sp["start"]:sp["end"]] != sp["answer"]:
                errors.append(f"Flashcard span mismatch in {fc['id']}")

    if errors:
        print("VERIFICATION FAILED:")
        for e in errors[:30]:
            print("  -", e)
        sys.exit(1)

    single_c = sum(1 for q in questions if q["type"] == "single")
    multi_c = sum(1 for q in questions if q["type"] == "multiple")
    judge_c = sum(1 for q in questions if q["type"] == "judge")
    judge_true = sum(1 for q in questions if q["type"] == "judge" and q["answer"] == ["A"])
    print("VERIFICATION PASSED!")
    print(f"  Laws: {len(laws)} (2026 new: {sum(1 for l in laws if l['isNew2026'])})")
    print(f"  Articles: {total_articles}")
    print(f"  Questions: {len(questions)} (single={single_c}, multiple={multi_c}, judge={judge_c} [true={judge_true}, false={judge_c-judge_true}])")
    print(f"  Flashcards: {len(flashcards)}")
    print(f"  Laws with questions: {len(q_laws)}/44")
    # Print per-category breakdown
    print("  By category:")
    for cat in CATEGORIES:
        cid = cat["id"]
        cl = [l for l in laws if l["category"] == cid]
        cq = [q for q in questions if q["category"] == cid]
        cf = [f for f in flashcards if f["category"] == cid]
        print(f"    {cat['name']} ({cid}): {len(cl)} laws, {sum(l['articleCount'] for l in cl)} arts, {len(cq)} qs, {len(cf)} cards")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify", action="store_true", help="Run strict validation checks after build")
    args = parser.parse_args()

    rng = random.Random(20261221)

    (OUT_DIR / "laws").mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "search-chunks").mkdir(parents=True, exist_ok=True)

    laws = [parse_law_docx(meta) for meta in LAW_CATALOG]
    flashcards = build_flashcards(laws, rng)
    questions = build_questions(laws, rng)

    # Count questions & flashcards per law
    q_counts: Dict[str, int] = {}
    for q in questions:
        q_counts[q["lawId"]] = q_counts.get(q["lawId"], 0) + 1
    fc_counts: Dict[str, int] = {}
    for f in flashcards:
        fc_counts[f["lawId"]] = fc_counts.get(f["lawId"], 0) + 1

    # Write individual law JSONs
    for law in laws:
        out_path = OUT_DIR / "laws" / f"{law['id']}.json"
        with open(out_path, "w", encoding="utf-8") as fp:
            json.dump(law, fp, ensure_ascii=False, separators=(",", ":"))

    # Write category search chunks
    for cat in CATEGORIES:
        cid = cat["id"]
        chunk = []
        for law in laws:
            if law["category"] != cid:
                continue
            for art in law["articles"]:
                chunk.append({
                    "lawId": law["id"],
                    "lawTitle": law["shortTitle"],
                    "category": cid,
                    "isNew2026": law["isNew2026"],
                    "articleId": art["id"],
                    "numText": art["numText"],
                    "text": art["text"],
                })
        out_path = OUT_DIR / "search-chunks" / f"{cid}.json"
        with open(out_path, "w", encoding="utf-8") as fp:
            json.dump(chunk, fp, ensure_ascii=False, separators=(",", ":"))

    # Write manifest
    manifest = {
        "version": "1.0.0",
        "generatedAt": "2026-12-21",
        "totalLaws": len(laws),
        "totalArticles": sum(l["articleCount"] for l in laws),
        "totalChars": sum(l["charCount"] for l in laws),
        "totalQuestions": len(questions),
        "totalFlashcards": len(flashcards),
        "missingSyllabusNote": "大纲第45项《习近平法治思想学习纲要（2025年版）》为出版物，暂未收录原文，可在“法库”或“我的”页面导入 TXT/MD 补充资料或外部题库。",
        "categories": CATEGORIES,
        "laws": [
            {
                "id": l["id"],
                "title": l["title"],
                "shortTitle": l["shortTitle"],
                "category": l["category"],
                "revisionDate": l["revisionDate"],
                "isNew2026": l["isNew2026"],
                "priority": l["priority"],
                "articleCount": l["articleCount"],
                "charCount": l["charCount"],
                "questionCount": q_counts.get(l["id"], 0),
                "flashcardCount": fc_counts.get(l["id"], 0),
                "tocCount": len(l["toc"]),
            }
            for l in laws
        ],
    }
    with open(OUT_DIR / "manifest.json", "w", encoding="utf-8") as fp:
        json.dump(manifest, fp, ensure_ascii=False, separators=(",", ":"))

    with open(OUT_DIR / "questions.json", "w", encoding="utf-8") as fp:
        json.dump(questions, fp, ensure_ascii=False, separators=(",", ":"))

    with open(OUT_DIR / "flashcards.json", "w", encoding="utf-8") as fp:
        json.dump(flashcards, fp, ensure_ascii=False, separators=(",", ":"))

    print(f"Generated offline data into {OUT_DIR}")
    if args.verify:
        verify_outputs(manifest, laws, questions, flashcards)


if __name__ == "__main__":
    main()
