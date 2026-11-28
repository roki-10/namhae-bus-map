"""Build the Artifact-compatible page with all local JavaScript inlined."""

import importlib.util
from pathlib import Path
import re


def build(repo_root, out_path) -> str:
    """Write the UTF-8/LF single-file page and return its contents."""
    repo_root = Path(repo_root)
    spec = importlib.util.spec_from_file_location(
        "emit_data_js", repo_root / "scripts" / "emit_data_js.py"
    )
    emitter = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(emitter)
    template = (repo_root / "src" / "index.html").read_text(encoding="utf-8")
    insertions = {
        "/*DATA*/": emitter.emit_data_js(repo_root),
        "/*ENGINE*/": (repo_root / "src" / "engine.js").read_text(encoding="utf-8"),
        "/*APP*/": (repo_root / "src" / "app.js").read_text(encoding="utf-8"),
    }
    for placeholder in insertions:
        if template.count(placeholder) != 1:
            raise ValueError(f"Expected exactly one {placeholder} in template")
    # A one-pass substitution does not interpret placeholders within inserted data.
    output = re.sub(
        r"/\*(?:DATA|ENGINE|APP)\*/",
        lambda match: insertions[match[0]].replace("</", "<\\/"),
        template,
    )
    for placeholder in insertions:
        if placeholder in output:
            raise ValueError(f"Unreplaced placeholder: {placeholder}")
    output = output.replace("\r\n", "\n").replace("\r", "\n")
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="\n") as stream:
        stream.write(output)
    return output


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    result = build(root, root / "dist" / "namhae-bus.html")
    print(f"Wrote dist/namhae-bus.html (UTF-8, LF; {len(result.encode('utf-8')):,} bytes)")
