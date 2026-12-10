import datetime
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

RSS_URL = "https://pib.gov.in/RssMain.aspx?ModId=6&Lang=2&Regid=3"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-flash-latest")
MAX_NEWS_ITEMS = 10
MAX_WORDS_PER_NEWS = 130

HIGH_VALUE_KEYWORDS = (
    "योजना", "मिशन", "अभियान", "मंत्रिमंडल", "कैबिनेट", "समझौता", "MoU", "करोड़",
    "प्रतिशत", "%", "सम्मेलन", "शिखर", "रिपोर्ट", "सूचकांक", "विधेयक", "अधिनियम",
    "बजट", "रक्षा", "अंतरिक्ष", "इसरो", "पर्यावरण", "ऊर्जा", "डिजिटल", "विनिर्माण",
    "आर्थिक", "निर्यात", "जीडीपी", "आरबीआई", "नवाचार", "प्रौद्योगिकी", "रेलवे", "स्वास्थ्य",
)

LOW_VALUE_KEYWORDS = (
    "शोक", "निधन पर", "श्रद्धांजलि", "सुभाषित", "जन्मदिन", "बधाई दी", "स्वास्थ्य जांच शिविर",
)

FALLBACK_MINISTRIES = [
    "वित्त मंत्रालय",
    "गृह मंत्रालय",
    "स्वास्थ्य एवं परिवार कल्याण मंत्रालय",
    "शिक्षा मंत्रालय",
    "कृषि एवं किसान कल्याण मंत्रालय",
    "वाणिज्य एवं उद्योग मंत्रालय",
    "पर्यावरण, वन एवं जलवायु परिवर्तन मंत्रालय",
    "इलेक्ट्रॉनिकी और सूचना प्रौद्योगिकी मंत्रालय",
]


def fetch_text(url: str, timeout: int = 20) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def clean_html(raw: str) -> str:
    text = re.sub(r"<script.*?</script>", " ", raw, flags=re.S | re.I)
    text = re.sub(r"<style.*?</style>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+([।,.:;?!])", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def trim_sentence(text: str, max_words: int) -> str:
    words = text.split()
    if len(words) <= max_words:
        return text
    snippet = " ".join(words[:max_words])
    for sep in ("।", "."):
        idx = snippet.rfind(sep)
        if idx > len(snippet) * 0.5:
            return snippet[: idx + 1]
    return snippet + "..."


def score_release(title: str, ministry: str, sentences: list[str]) -> int:
    blob = f"{title} {ministry} {' '.join(sentences[:5])}"
    score = 0
    for kw in HIGH_VALUE_KEYWORDS:
        if kw in blob:
            score += 2
    for kw in LOW_VALUE_KEYWORDS:
        if kw in blob:
            score -= 5
    if ministry not in ("PIB Backgrounder", "भारत सरकार", ""):
        score += 1
    return score


def extract_crisp_bullets(sentences: list[str], max_bullets: int = 4, max_words: int = MAX_WORDS_PER_NEWS) -> list[str]:
    if not sentences:
        return ["विस्तृत विवरण आधिकारिक PIB लिंक पर उपलब्ध है।"]

    scored: list[tuple[int, int, str]] = []
    for idx, sent in enumerate(sentences):
        s_score = 3 if idx == 0 else 0
        if re.search(r"\d+", sent):
            s_score += 3
        if any(k in sent for k in ("उद्देश्य", "योजना", "समझौता", "लक्ष्य", "करोड़", "लाख", "प्रतिशत", "%", "भारत")):
            s_score += 2
        scored.append((s_score, idx, sent))

    top = sorted(scored, key=lambda x: (-x[0], x[1]))[:max_bullets]
    top_ordered = sorted(top, key=lambda x: x[1])

    bullets: list[str] = []
    word_total = 0
    for _, _, sent in top_ordered:
        trimmed = trim_sentence(sent, 35)
        w = len(trimmed.split())
        if word_total + w > max_words and bullets:
            break
        bullets.append(trimmed)
        word_total += w

    return bullets


def parse_press_release(url: str, title: str) -> dict[str, object]:
    page_html = fetch_text(url)

    ministry_match = re.search(
        r'<div[^>]*class="[^"]*MinistryNameSubhead[^"]*"[^>]*>(.*?)</div>',
        page_html,
        flags=re.S | re.I,
    )
    date_match = re.search(
        r'<div[^>]*class="[^"]*ReleaseDateSubHeaddateTime[^"]*"[^>]*>(.*?)</div>',
        page_html,
        flags=re.S | re.I,
    )

    ministry = clean_html(ministry_match.group(1)) if ministry_match else "भारत सरकार"
    date_str = clean_html(date_match.group(1)) if date_match else ""
    date_str = re.sub(r"^प्रविष्टि तिथि:\s*", "", date_str).strip()

    raw_paras = re.findall(r"<p[^>]*>(.*?)</p>", page_html, flags=re.S | re.I)
    sentences: list[str] = []
    seen: set[str] = set()

    for p in raw_paras:
        txt = clean_html(p)
        if not txt or len(txt) < 35:
            continue
        if txt == ministry or txt == title:
            continue
        if txt.startswith(("***", "पीआईबी", "PIB", "Release ID", "प्रविष्टि तिथि", "Posted On")):
            continue
        for s in re.split(r"(?<=[।.])\s+", txt):
            s = s.strip()
            if len(s) < 30 or s in seen:
                continue
            seen.add(s)
            sentences.append(s)

    bullets = extract_crisp_bullets(sentences)
    rel_score = score_release(title, ministry, sentences)
    raw_excerpt = trim_sentence(" ".join(sentences), 350)

    return {
        "ministry": ministry,
        "date": date_str,
        "bullets": bullets,
        "raw_excerpt": raw_excerpt,
        "score": rel_score,
    }


def shorten_title(title: str, max_words: int = 14) -> str:
    clean = re.sub(r'[“”"\']', "", title).split(":")[0].strip()
    words = clean.split()
    if len(words) <= max_words:
        return clean
    return " ".join(words[:max_words]) + "..."


def enhance_with_gemini(releases: list[dict[str, object]], api_key: str) -> dict[str, object] | None:
    """Use Gemini 2.5 Flash to create coaching-grade Hindi summaries, GS tags, and 10 UPSC/PCS MCQs."""
    input_articles = [
        {
            "index": idx,
            "title": r["title"],
            "ministry": r["ministry"],
            "date": r["date"],
            "content": r["raw_excerpt"],
        }
        for idx, r in enumerate(releases, start=1)
    ]

    prompt = (
        "आप UPSC और State PCS के सर्वश्रेष्ठ हिंदी करंट अफेयर्स विशेषज्ञ हैं। "
        "नीचे दी गई 10 सरकारी PIB प्रेस विज्ञप्तियों के आधार पर बिल्कुल सटीक, तथ्यात्मक और परीक्षा-उपयोगी JSON तैयार करें। "
        "कोई भी आँकड़ा या तथ्य अपनी तरफ से न जोड़ें, केवल दिए गए कंटेंट का उपयोग करें।\n\n"
        "आवश्यक JSON फॉर्मेट:\n"
        "{\n"
        '  "news": [\n'
        "    {\n"
        '      "index": 1,\n'
        '      "title": "संक्षिप्त एवं स्पष्ट हिंदी शीर्षक",\n'
        '      "gs_tag": "#GS3_Economy या #GS2_Polity या #GS2_Schemes या #GS3_Environment या #GS3_SciTech या #GS1_Culture",\n'
        '      "bullets": ["मुख्य बिंदु 1 (क्या/उद्देश्य)", "मुख्य बिंदु 2 (प्रमुख आँकड़े/बजट/लक्ष्य)", "मुख्य बिंदु 3 (महत्व/संबंधित संस्थान)"],\n'
        '      "prelims_fact": "Prelims के लिए 1 सटीक वन-लाइनर तथ्य"\n'
        "    }\n"
        "  ],\n"
        '  "mcqs": [\n'
        "    {\n"
        '      "type": "UPSC" या "PCS",\n'
        '      "question": "सवाल का टेक्स्ट (अधिकतम 260 अक्षर ताकि Telegram Poll में फिट हो)। UPSC सवालों में 1. व 2. कथन रखें।",\n'
        '      "options": ["विकल्प A", "विकल्प B", "विकल्प C", "विकल्प D"],\n'
        '      "correct_option_id": 0,\n'
        '      "explanation": "1 वाक्य में सटीक हिंदी व्याख्या (अधिकतम 180 अक्षर)"\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        "नियम:\n"
        "1. mcqs में कुल 10 प्रश्न हों (5 UPSC कथन-आधारित और 5 State PCS तथ्यात्मक)।\n"
        "2. सही उत्तर (correct_option_id: 0, 1, 2, 3) अलग-अलग विकल्पों में संतुलित रखें।\n"
        "3. हर option अधिकतम 90 अक्षरों का हो और question अधिकतम 260 अक्षरों का हो।\n\n"
        f"PIB डेटा:\n{json.dumps(input_articles, ensure_ascii=False)}"
    )

    payload = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.2,
        },
    }).encode("utf-8")

    last_err: Exception | None = None
    for model_name in GEMINI_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(raw_text)
            if "news" in parsed and "mcqs" in parsed and len(parsed["mcqs"]) >= 5:
                print(f"Gemini model used: {model_name}")
                return parsed
        except Exception as exc:
            last_err = exc
            continue

    if last_err:
        raise last_err
    return None


def generate_fallback_mcqs(releases: list[dict[str, object]], max_q: int = 10) -> tuple[list[str], list[str], list[dict[str, object]]]:
    all_ministries = []
    for r in releases:
        m = str(r["ministry"])
        if m not in ("PIB Backgrounder", "भारत सरकार", "") and m not in all_ministries:
            all_ministries.append(m)
    for fm in FALLBACK_MINISTRIES:
        if fm not in all_ministries:
            all_ministries.append(fm)

    selected = releases[:max_q]
    q_lines: list[str] = []
    ans_lines: list[str] = []
    quiz_items: list[dict[str, object]] = []

    for idx, rel in enumerate(selected, start=1):
        title = str(rel["title"])
        short_t = shorten_title(title)
        ministry = str(rel["ministry"])
        bullets: list[str] = rel["bullets"]  # type: ignore[assignment]
        fact = bullets[1] if len(bullets) > 1 else bullets[0]
        wrong_ministry = next((m for m in all_ministries if m != ministry), "वित्त मंत्रालय")

        if idx % 2 == 1:
            mode = idx % 3
            if mode == 1:
                stmt1 = f"यह पहल मुख्य रूप से {ministry} से संबंधित है।"
                stmt2 = fact
                correct_idx = 2
                correct_opt = "(c) 1 और 2 दोनों"
                explain = f"दोनों कथन सही हैं; यह विषय {ministry} से संबंधित है।"
            elif mode == 2:
                stmt1 = f"यह पहल मुख्य रूप से {wrong_ministry} द्वारा जारी की गई है।"
                stmt2 = fact
                correct_idx = 1
                correct_opt = "(b) केवल 2"
                explain = f"कथन 1 गलत है क्योंकि यह {ministry} से संबंधित है, न कि {wrong_ministry} से।"
            else:
                stmt1 = f"यह पहल मुख्य रूप से {ministry} से संबंधित है।"
                stmt2 = f"इसका संचालन पूरी तरह {wrong_ministry} को सौंप दिया गया है।"
                correct_idx = 0
                correct_opt = "(a) केवल 1"
                explain = f"कथन 1 सही है ({ministry}); कथन 2 गलत है।"

            q_lines.append(f"### प्रश्न {idx} (UPSC पैटर्न): '{short_t}' के संदर्भ में निम्नलिखित कथनों पर विचार कीजिए:")
            q_lines.append(f"1. {stmt1}")
            q_lines.append(f"2. {stmt2}")
            q_lines.append("")
            q_lines.append("- (a) केवल 1")
            q_lines.append("- (b) केवल 2")
            q_lines.append("- (c) 1 और 2 दोनों")
            q_lines.append("- (d) न तो 1, न ही 2")
            q_lines.append("")

            poll_q = f"Q{idx} (UPSC): '{short_t}'\n1. {stmt1}\n2. {trim_sentence(stmt2, 22)}"
            if len(poll_q) > 295:
                poll_q = poll_q[:292] + "..."
            quiz_items.append({
                "question": poll_q,
                "options": ["केवल 1", "केवल 2", "1 और 2 दोनों", "न तो 1, न ही 2"],
                "correct_option_id": correct_idx,
                "explanation": explain[:195],
            })
        else:
            distractors = [m for m in all_ministries if m != ministry][:3]
            options = distractors[:]
            insert_pos = idx % 4
            options.insert(insert_pos, ministry)
            labels = ["(a)", "(b)", "(c)", "(d)"]
            correct_opt = f"{labels[insert_pos]} {ministry}"
            explain = f"आधिकारिक PIB विज्ञप्ति के अनुसार यह विषय {ministry} से संबंधित है।"

            q_lines.append(f"### प्रश्न {idx} (PCS पैटर्न): हाल ही में समाचारों में रहा '{short_t}' किस मंत्रालय/संस्थान से संबंधित है?")
            for lbl, opt in zip(labels, options):
                q_lines.append(f"- {lbl} {opt}")
            q_lines.append("")

            poll_q = f"Q{idx} (PCS): हाल ही में चर्चित '{short_t}' किस मंत्रालय/संस्थान से संबंधित है?"
            if len(poll_q) > 295:
                poll_q = poll_q[:292] + "..."
            quiz_items.append({
                "question": poll_q,
                "options": [opt[:95] for opt in options],
                "correct_option_id": insert_pos,
                "explanation": explain[:195],
            })

        ans_lines.append(f"- **प्रश्न {idx}:** **{correct_opt}** — {explain}")

    return q_lines, ans_lines, quiz_items


def main() -> int:
    ist = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
    today_ist = datetime.datetime.now(ist).strftime("%Y-%m-%d")
    out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), f"PIB_{today_ist}.md")

    rss_xml = fetch_text(RSS_URL)
    root = ET.fromstring(rss_xml.lstrip("\ufeff"))
    items = root.findall("./channel/item")

    if not items:
        print("RSS feed me koi item nahi mila.")
        return 1

    parsed_all: list[dict[str, object]] = []
    for item in items:
        title_el = item.find("title")
        link_el = item.find("link")
        if title_el is None or link_el is None:
            continue
        title = clean_html(title_el.text or "")
        link = (link_el.text or "").strip()
        if not title or not link:
            continue

        try:
            details = parse_press_release(link, title)
        except Exception:
            continue

        parsed_all.append({"title": title, "link": link, **details})

    top_releases = sorted(parsed_all, key=lambda x: -int(x["score"]))[:MAX_NEWS_ITEMS]

    ai_data = None
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key:
        try:
            ai_data = enhance_with_gemini(top_releases, gemini_key)
            if ai_data:
                print("Enhanced with Gemini AI successfully!")
        except Exception as exc:
            print(f"Gemini AI fallback triggered: {exc}")

    lines = [
        f"# PIB डेली करंट अफेयर्स कैप्सूल ({today_ist})",
        "",
        "स्रोत: [प्रेस इन्फॉर्मेशन ब्यूरो (PIB)](https://pib.gov.in) | टॉप 10 परीक्षा-उपयोगी खबरें + 10 UPSC/PCS प्रश्न",
        "",
        "---",
        "",
        f"## {today_ist} की टॉप {len(top_releases)} प्रमुख खबरें",
        "",
    ]

    web_news: list[dict[str, object]] = []
    web_mcqs: list[dict[str, object]] = []

    if ai_data:
        ai_news_map = {int(n["index"]): n for n in ai_data["news"] if "index" in n}
        for count, rel in enumerate(top_releases, start=1):
            ai_item = ai_news_map.get(count, {})
            title = ai_item.get("title") or rel["title"]
            gs_tag = ai_item.get("gs_tag", "")
            bullets = ai_item.get("bullets") or rel["bullets"]
            prelims_fact = ai_item.get("prelims_fact", "")

            web_news.append({
                "title": title,
                "ministry": rel["ministry"],
                "date": rel["date"],
                "gs_tag": gs_tag,
                "bullets": bullets,
                "prelims_fact": prelims_fact,
                "link": rel["link"],
            })

            lines.append(f"### {count}. {title}")
            meta = f"**मंत्रालय:** {rel['ministry']}"
            if rel["date"]:
                meta += f"  |  **दिनांक:** {rel['date']}"
            if gs_tag:
                meta += f"  |  {gs_tag}"
            lines.append(meta)
            lines.append("")
            for b in bullets:
                lines.append(f"- {b}")
            if prelims_fact:
                lines.append(f"- **Prelims विशेष:** {prelims_fact}")
            lines.append("")
            lines.append(f"**स्रोत:** [PIB आधिकारिक लिंक]({rel['link']})")
            lines.append("")
            lines.append("---")
            lines.append("")

        labels = ["(a)", "(b)", "(c)", "(d)"]
        q_lines = []
        ans_lines = []
        quiz_items = []
        for idx, mcq in enumerate(ai_data["mcqs"][:10], start=1):
            q_type = mcq.get("type", "UPSC")
            q_text = str(mcq["question"]).strip()
            opts = [str(o).strip()[:95] for o in mcq["options"][:4]]
            c_idx = int(mcq.get("correct_option_id", 0))
            if not (0 <= c_idx < len(opts)):
                c_idx = 0
            explain = str(mcq.get("explanation", "")).strip()

            q_lines.append(f"### प्रश्न {idx} ({q_type} पैटर्न): {q_text}")
            for lbl, opt in zip(labels, opts):
                q_lines.append(f"- {lbl} {opt}")
            q_lines.append("")

            ans_lines.append(f"- **प्रश्न {idx}:** **{labels[c_idx]} {opts[c_idx]}** — {explain}")

            poll_q = f"Q{idx} ({q_type}): {q_text}"
            if len(poll_q) > 295:
                poll_q = poll_q[:292] + "..."
            quiz_items.append({
                "question": poll_q,
                "options": opts,
                "correct_option_id": c_idx,
                "explanation": explain[:195],
            })
            web_mcqs.append({
                "type": q_type,
                "question": q_text,
                "options": opts,
                "correct_option_id": c_idx,
                "explanation": explain,
            })
    else:
        for count, rel in enumerate(top_releases, start=1):
            web_news.append({
                "title": rel["title"],
                "ministry": rel["ministry"],
                "date": rel["date"],
                "gs_tag": "",
                "bullets": rel["bullets"],
                "prelims_fact": "",
                "link": rel["link"],
            })
            lines.append(f"### {count}. {rel['title']}")
            meta = f"**मंत्रालय:** {rel['ministry']}"
            if rel["date"]:
                meta += f"  |  **दिनांक:** {rel['date']}"
            lines.append(meta)
            lines.append("")
            for b in rel["bullets"]:  # type: ignore[attr-defined]
                lines.append(f"- {b}")
            lines.append("")
            lines.append(f"**स्रोत:** [PIB आधिकारिक लिंक]({rel['link']})")
            lines.append("")
            lines.append("---")
            lines.append("")
        q_lines, ans_lines, quiz_items = generate_fallback_mcqs(top_releases, max_q=10)
        web_mcqs = [{"type": "UPSC/PCS", **q} for q in quiz_items]

    lines.append("## अभ्यास प्रश्न: 10 संभावित सवाल (UPSC एवं State PCS पैटर्न)")
    lines.append("")
    lines.extend(q_lines)
    lines.append("---")
    lines.append("")
    lines.append("## उत्तरमाला एवं व्याख्या (Answer Key)")
    lines.append("")
    lines.extend(ans_lines)
    lines.append("")

    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    quiz_path = os.path.splitext(out_path)[0] + ".quiz.json"
    with open(quiz_path, "w", encoding="utf-8") as f:
        json.dump(quiz_items, f, ensure_ascii=False, indent=2)

    web_path = os.path.splitext(out_path)[0] + ".web.json"
    with open(web_path, "w", encoding="utf-8") as f:
        json.dump({"date": today_ist, "news": web_news, "mcqs": web_mcqs}, f, ensure_ascii=False, indent=2)

    print(f"Created crisp Top-{len(top_releases)} PIB capsule + {len(quiz_items)} MCQs -> {out_path} & {quiz_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
