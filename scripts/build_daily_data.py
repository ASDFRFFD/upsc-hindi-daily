import datetime
import glob
import json
import os
import shutil
import subprocess
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS_DIR = os.path.join(BASE_DIR, "scripts")
DATA_DIR = os.path.join(BASE_DIR, "data")


def run_step(script_name: str, out_md: str) -> None:
    script_path = os.path.join(SCRIPTS_DIR, script_name)
    subprocess.run([sys.executable, script_path, out_md], check=True)


def build_monthly_archives() -> list[str]:
    """Merge all daily PIB JSONs per YYYY-MM into month-YYYY-MM.json (deduplicated news + all MCQs)."""
    daily_files = sorted(glob.glob(os.path.join(DATA_DIR, "pib-????-??-??.json")))
    by_month: dict[str, list[str]] = {}
    for path in daily_files:
        fname = os.path.basename(path)
        ym = fname[4:11]  # YYYY-MM
        by_month.setdefault(ym, []).append(path)

    months = sorted(by_month.keys(), reverse=True)
    for ym in months:
        seen_links: set[str] = set()
        seen_questions: set[str] = set()
        merged_news: list[dict] = []
        merged_mcqs: list[dict] = []

        # Newest day first inside monthly capsule
        for path in sorted(by_month[ym], reverse=True):
            with open(path, "r", encoding="utf-8") as f:
                day_data = json.load(f)
            day_date = day_data.get("date", "")
            for n in day_data.get("news", []):
                key = n.get("link") or n.get("title", "")
                if key and key in seen_links:
                    continue
                if key:
                    seen_links.add(key)
                item = dict(n)
                item["day_date"] = day_date
                merged_news.append(item)

            for q in day_data.get("mcqs", []):
                qkey = q.get("question", "")
                if qkey and qkey in seen_questions:
                    continue
                if qkey:
                    seen_questions.add(qkey)
                q_item = dict(q)
                q_item["day_date"] = day_date
                merged_mcqs.append(q_item)

        month_payload = {
            "month": ym,
            "days_count": len(by_month[ym]),
            "news": merged_news,
            "mcqs": merged_mcqs,
        }
        with open(os.path.join(DATA_DIR, f"month-{ym}.json"), "w", encoding="utf-8") as f:
            json.dump(month_payload, f, ensure_ascii=False, indent=2)

    return months


def update_index(today_str: str, months: list[str]) -> None:
    index_path = os.path.join(DATA_DIR, "index.json")
    dates: list[str] = []
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as f:
            dates = json.load(f).get("dates", [])
    if today_str not in dates:
        dates.insert(0, today_str)
    dates = sorted(set(dates), reverse=True)[:90]
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "latest": dates[0],
                "dates": dates,
                "latest_month": months[0] if months else today_str[:7],
                "months": months,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )


def main() -> int:
    os.makedirs(DATA_DIR, exist_ok=True)
    ist = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
    today_str = datetime.datetime.now(ist).strftime("%Y-%m-%d")

    tmp_pib_md = os.path.join(DATA_DIR, f"_tmp_pib_{today_str}.md")
    tmp_ncert_md = os.path.join(DATA_DIR, f"_tmp_ncert_{today_str}.md")

    try:
        run_step("fetch_pib_hindi.py", tmp_pib_md)
        pib_web = os.path.splitext(tmp_pib_md)[0] + ".web.json"
        if os.path.exists(pib_web):
            shutil.copyfile(pib_web, os.path.join(DATA_DIR, f"pib-{today_str}.json"))
            shutil.copyfile(pib_web, os.path.join(DATA_DIR, "pib-latest.json"))
    except Exception as exc:
        print(f"PIB update warning: {exc}")

    try:
        run_step("generate_ncert_lesson.py", tmp_ncert_md)
        ncert_web = os.path.splitext(tmp_ncert_md)[0] + ".web.json"
        if os.path.exists(ncert_web):
            shutil.copyfile(ncert_web, os.path.join(DATA_DIR, f"ncert-{today_str}.json"))
            shutil.copyfile(ncert_web, os.path.join(DATA_DIR, "ncert-latest.json"))
    except Exception as exc:
        print(f"NCERT update warning: {exc}")

    for path in os.listdir(DATA_DIR):
        if path.startswith("_tmp_"):
            os.remove(os.path.join(DATA_DIR, path))

    months = build_monthly_archives()
    update_index(today_str, months)
    print(f"Website daily + monthly data updated for {today_str} (months: {months})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
