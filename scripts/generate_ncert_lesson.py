import datetime
import json
import os
import sys
import time
import urllib.request

GEMINI_MODELS = ("gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-flash-latest")
START_DATE = datetime.date(2026, 12, 10)


def generate_lesson_with_gemini(chapter_info: dict, api_key: str) -> dict:
    prompt = (
        "आप UPSC CSE और State PCS के सर्वश्रेष्ठ हिंदी माध्यम शिक्षक हैं। "
        "आपको नीचे दिए गए NCERT अध्याय को बिल्कुल बेसिक से UPSC स्तर की समझ के अनुसार पढ़ाना है।\n\n"
        f"विषय: {chapter_info['subject']}\n"
        f"कक्षा: {chapter_info['class']}\n"
        f"पुस्तक: {chapter_info['book']}\n"
        f"अध्याय {chapter_info['chapter_no']}: {chapter_info['chapter']}\n\n"
        "नीचे दिए गए सटीक JSON फॉर्मेट में विस्तृत, गहन और परीक्षा-उपयोगी उत्तर दें (ताकि छात्र को अलग से NCERT किताब न खोलनी पड़े):\n"
        "{\n"
        '  "understanding_paragraphs": [\n'
        '    "पैराग्राफ 1: अध्याय की पृष्ठभूमि, परिचय और मुख्य प्रश्न (100-130 शब्द)",\n'
        '    "पैराग्राफ 2: मुख्य अवधारणा भाग-1 उदाहरण सहित (100-130 शब्द)",\n'
        '    "पैराग्राफ 3: मुख्य अवधारणा भाग-2 उदाहरण सहित (100-130 शब्द)",\n'
        '    "पैराग्राफ 4: मुख्य अवधारणा भाग-3 और तुलनात्मक विश्लेषण (100-130 शब्द)",\n'
        '    "पैराग्राफ 5: मुख्य अवधारणा भाग-4 / चुनौतियाँ व समाधान (100-130 शब्द)",\n'
        '    "पैराग्राफ 6: ALL EXAM (Prelims एवं Mains) के लिए समग्र जुड़ाव व निष्कर्ष (90-120 शब्द)"\n'
        "  ],\n"
        '  "revision_notes": [\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 1 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 2 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 3 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 4 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 5 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 6 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 7 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 8 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 9 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 10 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 11 (25-40 शब्द)",\n'
        '    "विस्तृत परीक्षा बिंदु / परिभाषा / तथ्य 12 (25-40 शब्द)"\n'
        "  ],\n"
        '  "mains_questions": [\n'
        "    {\n"
        '      "question": "ALL EXAM Mains प्रश्न 1 (150 शब्द)",\n'
        '      "intro": "भूमिका में क्या लिखें (1-2 वाक्य)",\n'
        '      "body": ["मुख्य बिंदु 1", "मुख्य बिंदु 2", "मुख्य बिंदु 3"],\n'
        '      "conclusion": "निष्कर्ष में क्या लिखें (1-2 वाक्य)"\n'
        "    },\n"
        "    {\n"
        '      "question": "ALL EXAM Mains प्रश्न 2 (250 शब्द)",\n'
        '      "intro": "भूमिका में क्या लिखें (1-2 वाक्य)",\n'
        '      "body": ["मुख्य बिंदु 1", "मुख्य बिंदु 2", "मुख्य बिंदु 3"],\n'
        '      "conclusion": "निष्कर्ष में क्या लिखें (1-2 वाक्य)"\n'
        "    }\n"
        "  ],\n"
        '  "prelims_mcqs": [\n'
        "    {\n"
        '      "type": "ALL EXAM",\n'
        '      "question": "सवाल (अधिकतम 260 अक्षर ताकि Telegram Poll में फिट हो)। UPSC सवालों में 1. व 2. कथन रखें।",\n'
        '      "options": ["विकल्प A", "विकल्प B", "विकल्प C", "विकल्प D"],\n'
        '      "correct_option_id": 0,\n'
        '      "explanation": "1 वाक्य में सटीक हिंदी व्याख्या (अधिकतम 180 अक्षर)"\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        "नियम:\n"
        "1. prelims_mcqs में कुल 5 प्रश्न हों (3 UPSC कथन-आधारित और 2 State PCS तथ्यात्मक)।\n"
        "2. सही उत्तर (correct_option_id: 0, 1, 2, 3) अलग-अलग विकल्पों में रखें।\n"
        "3. हर option अधिकतम 90 अक्षरों का और question अधिकतम 260 अक्षरों का हो।\n"
    )

    payload = json.dumps({
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.25,
        },
    }).encode("utf-8")

    last_err: Exception | None = None
    for attempt in range(2):
        for model_name in GEMINI_MODELS:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
            req = urllib.request.Request(
                url,
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=75) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(raw_text)
                if "understanding_paragraphs" in parsed and "prelims_mcqs" in parsed:
                    print(f"NCERT lesson generated via {model_name}")
                    return parsed
            except Exception as exc:
                last_err = exc
                time.sleep(2)
                continue
        time.sleep(5)

    raise RuntimeError(f"Gemini failed for NCERT lesson: {last_err}")


def main() -> int:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("Error: GEMINI_API_KEY set karein.")
        return 1

    base_dir = os.path.dirname(os.path.abspath(__file__))
    syllabus_path = os.path.join(base_dir, "ncert_syllabus.json")
    with open(syllabus_path, "r", encoding="utf-8") as f:
        syllabus = json.load(f)

    ist = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
    today_date = datetime.datetime.now(ist).date()
    day_offset = max(0, (today_date - START_DATE).days)
    if len(sys.argv) > 2 and sys.argv[2].isdigit():
        day_offset = int(sys.argv[2])

    chapter = syllabus[day_offset % len(syllabus)]
    day_num = day_offset + 1
    today_str = today_date.strftime("%Y-%m-%d")
    out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(base_dir, f"NCERT_Day{day_num}_{today_str}.md")

    lesson = generate_lesson_with_gemini(chapter, api_key)

    lines = [
        f"# डेली NCERT ALL EXAM क्लास — दिन {day_num} ({today_str})",
        "",
        f"स्रोत: NCERT ({chapter['class']} — {chapter['book']}) | विषय: {chapter['subject']}",
        "",
        "---",
        "",
        f"## अध्याय {chapter['chapter_no']}: {chapter['chapter']}",
        "",
        "### 1. अध्याय की आसान समझ (ALL EXAM Basic Understanding)",
        f"**मंत्रालय:** {chapter['subject']}  |  **दिनांक:** {chapter['class']} ({chapter['book']})",
        "",
    ]

    for para in lesson["understanding_paragraphs"]:
        lines.append(para)
        lines.append("")

    lines.append("---")
    lines.append("")
    lines.append("### 2. शॉर्ट रिवीजन नोट्स (Exam-Ready Points)")
    lines.append("")
    for note in lesson["revision_notes"]:
        lines.append(f"- {note}")
    lines.append("")
    lines.append("---")
    lines.append("")
    lines.append("### 3. Mains उत्तर-लेखन अभ्यास (ALL EXAM Pattern)")
    lines.append("")

    for idx, mq in enumerate(lesson["mains_questions"], start=1):
        lines.append(f"**Mains प्रश्न {idx}:** {mq['question']}")
        lines.append("")
        lines.append(f"- **भूमिका (Intro):** {mq['intro']}")
        for bp in mq["body"]:
            lines.append(f"- **मुख्य भाग:** {bp}")
        lines.append(f"- **निष्कर्ष (Conclusion):** {mq['conclusion']}")
        lines.append("")

    lines.append("---")
    lines.append("")
    lines.append("## अभ्यास प्रश्न: 5 Prelims सवाल (ALL EXAM पैटर्न)")
    lines.append("")

    labels = ["(a)", "(b)", "(c)", "(d)"]
    ans_lines = []
    quiz_items = []
    web_mcqs = []
    for idx, mcq in enumerate(lesson["prelims_mcqs"][:5], start=1):
        q_type = "ALL EXAM"
        q_text = str(mcq["question"]).strip()
        opts = [str(o).strip()[:95] for o in mcq["options"][:4]]
        c_idx = int(mcq.get("correct_option_id", 0))
        if not (0 <= c_idx < len(opts)):
            c_idx = 0
        explain = str(mcq.get("explanation", "")).strip()

        lines.append(f"### प्रश्न {idx} ({q_type} पैटर्न): {q_text}")
        for lbl, opt in zip(labels, opts):
            lines.append(f"- {lbl} {opt}")
        lines.append("")

        ans_lines.append(f"- **प्रश्न {idx}:** **{labels[c_idx]} {opts[c_idx]}** — {explain}")

        poll_q = f"NCERT Q{idx} ({q_type}): {q_text}"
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
    web_payload = {
        "day": day_num,
        "date": today_str,
        "subject": chapter["subject"],
        "class": chapter["class"],
        "book": chapter["book"],
        "chapter_no": chapter["chapter_no"],
        "chapter": chapter["chapter"],
        "understanding_paragraphs": lesson["understanding_paragraphs"],
        "revision_notes": lesson["revision_notes"],
        "mains_questions": lesson["mains_questions"],
        "mcqs": web_mcqs,
    }
    with open(web_path, "w", encoding="utf-8") as f:
        json.dump(web_payload, f, ensure_ascii=False, indent=2)

    print(f"Generated NCERT Day {day_num}: {chapter['chapter']} -> {out_path} & {quiz_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
