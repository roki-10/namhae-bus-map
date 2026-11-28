"""Emit the shared timetable and stop data for browser consumers."""

import json
from pathlib import Path


def emit_data_js(repo_root) -> str:
    """Read the repository JSON files and return a JavaScript assignment."""
    repo_root = Path(repo_root)
    data = {}
    for name in ("timetables", "stops"):
        with (repo_root / "data" / (name + ".json")).open(encoding="utf-8") as source:
            data[name] = json.load(source)
    return "window.NAMHAE_DATA = " + json.dumps(data, ensure_ascii=False) + ";"


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    javascript = emit_data_js(root)
    output = root / "build" / "data.js"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(javascript, encoding="utf-8")
    print("Wrote build/data.js (UTF-8)")
