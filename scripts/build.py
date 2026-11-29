"""Build the Artifact fragment and standalone pages with local scripts inlined."""

import importlib.util
from pathlib import Path
import re
import sys
from urllib.parse import quote


def _build_fragment(repo_root) -> str:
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
    return output


def _write_html(out_path, output) -> str:
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="\n") as stream:
        stream.write(output)
    return output


def build(repo_root, out_path) -> str:
    """Write the UTF-8/LF single-file fragment and return its contents."""
    return _write_html(out_path, _build_fragment(repo_root))


def build_preview(repo_root, preview_path) -> str:
    """Wrap the same built fragment in the Artifact viewer's document skeleton."""
    fragment = _build_fragment(repo_root)
    prefix = (
        '<!doctype html><html><head><meta charset=utf8>'
        '<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);'
        'padding-bottom:env(safe-area-inset-bottom,0px)}'
        'body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}'
        '[hidden]{display:none!important}</style></head><body>\n'
    )
    return _write_html(preview_path, prefix + fragment + '</body></html>\n')


def _site_document(repo_root, body_end="") -> str:
    fragment = _build_fragment(repo_root)
    metadata = re.match(
        r'<title>[^<]*</title>\n<meta name="claude:viewport-fit-sides" content="[^"]+">\n',
        fragment,
    )
    if metadata is None:
        raise ValueError("Expected the fragment to start with a title and viewer viewport metadata")
    return (
        '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
        + metadata[0] + '</head><body>\n'
        + fragment[metadata.end():] + body_end + '</body></html>\n'
    )


def build_site(repo_root, out_path) -> str:
    """Write the standalone public page and return its contents."""
    return _write_html(out_path, _site_document(repo_root))


def build_ui_test(repo_root, out_path) -> str:
    """Write the test app and return its fixed-viewport wrapper."""
    out_path = Path(out_path)
    app_path = out_path.with_name(out_path.stem + ".app.html")
    checks = (Path(repo_root) / "tests" / "ui.checks.js").read_text(encoding="utf-8")
    script = '<script>\n' + checks.replace("</", "<\\/") + '</script>\n'
    _write_html(app_path, _site_document(repo_root, script))
    wrapper = f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>UI checks</title></head>
<body>
<div id="ui-result"></div>
<script>
window.addEventListener('message', function (event) {{
  var frame = document.getElementById('ui-viewport');
  if (frame && event.source === frame.contentWindow && typeof event.data === 'string') {{
    document.getElementById('ui-result').textContent = event.data;
  }}
}});
</script>
<iframe id="ui-viewport" title="UI test viewport" width="360" height="800" style="border: 0"
  src="{quote(app_path.name)}"></iframe>
</body>
</html>
"""
    return _write_html(out_path, wrapper)


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    outputs = (
        (build, "dist/namhae-bus.html"),
        (build_preview, "build/preview.html"),
        (build_site, "site/index.html"),
    )
    if sys.argv[1:] == ["--ui-test"]:
        outputs = ((build_ui_test, "build/ui-test.html"),)
    for builder, path in outputs:
        output = builder(root, root / path)
        print(f"Wrote {path} (UTF-8, LF; {len(output.encode('utf-8')):,} bytes)")
