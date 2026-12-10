import datetime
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


def update_index(today_str: str) -> None:
    index_path = os.path.join(DATA_DIR, "index.json")
    dates: list[str] = []
    if os.path.exists(index_path):
        with open(index_path, "r", encoding="utf-8") as f:
            dates = json.load(f).get("dates", [])
    if today_str not in dates:
        dates.insert(0, today_str)
    dates = sorted(set(dates), reverse=True)[:60]
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump({"latest": dates[0], "dates": dates}, f, ensure_ascii=False, indent=2)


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

    update_index(today_str)
    print(f"Website data updated for {today_str} in {DATA_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
