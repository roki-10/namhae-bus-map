"""Build the Artifact-compatible page with all local JavaScript inlined."""

import importlib.util
import json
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
    try:
        config = json.loads((repo_root / "config" / "kakao.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        config = {}
    insertions = {
        "/*DATA*/": emitter.emit_data_js(repo_root),
        "/*ENGINE*/": (repo_root / "src" / "engine.js").read_text(encoding="utf-8"),
        "/*KAKAO_KEY*/": json.dumps(config.get("javascriptKey") or ""),
        "/*APP*/": (repo_root / "src" / "app.js").read_text(encoding="utf-8"),
    }
    for placeholder in insertions:
        if template.count(placeholder) != 1:
            raise ValueError(f"Expected exactly one {placeholder} in template")
    # A one-pass substitution does not interpret placeholders within inserted data.
    output = re.sub(
        r"/\*(?:DATA|ENGINE|KAKAO_KEY|APP)\*/",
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


def build_preview(repo_root, preview_path) -> str:
    """Wrap the same built fragment in the Artifact viewer's document skeleton."""
    fragment = build(repo_root, preview_path)
    prefix = (
        '<!doctype html><html><head><meta charset=utf8>'
        '<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);'
        'padding-bottom:env(safe-area-inset-bottom,0px)}'
        'body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}'
        '[hidden]{display:none!important}</style></head><body>\n'
    )
    output = prefix + fragment + '</body></html>\n'
    with Path(preview_path).open("w", encoding="utf-8", newline="\n") as stream:
        stream.write(output)
    return output


def build_site(repo_root, out_path) -> str:
    """Promote the fragment's leading title into a standalone Korean document."""
    fragment = build(repo_root, out_path)
    title, _, body = fragment.partition("\n")
    if not re.fullmatch(r"<title>[^<]+</title>", title):
        raise ValueError("Expected the fragment to start with a title")
    output = (
        '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
        + title + "</head><body>\n" + body + "</body></html>\n"
    )
    Path(out_path).write_text(output, encoding="utf-8", newline="\n")
    return output


def build_ui_test(repo_root, out_path) -> str:
    """Run the UI checks after the app has started in the standalone page."""
    site = build_site(repo_root, out_path)
    # The checks use a local map double and must also work without a font request.
    site = re.sub(r'<link href="https://fonts\.googleapis\.com/[^"]+" rel="stylesheet">\n', "", site)
    checks = (Path(repo_root) / "tests" / "ui.checks.js").read_text(encoding="utf-8")
    script = "<script>\n" + checks.replace("</", "<\\/") + "</script>\n"
    output = site.replace("</body>", script + "</body>")
    Path(out_path).write_text(output, encoding="utf-8", newline="\n")
    return output


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    result = build(root, root / "dist" / "namhae-bus.html")
    print(f"Wrote dist/namhae-bus.html (UTF-8, LF; {len(result.encode('utf-8')):,} bytes)")
    preview = build_preview(root, root / "build" / "preview.html")
    print(f"Wrote build/preview.html (UTF-8, LF; {len(preview.encode('utf-8')):,} bytes)")
    site = build_site(root, root / "site" / "index.html")
    print(f"Wrote site/index.html (UTF-8, LF; {len(site.encode('utf-8')):,} bytes)")
