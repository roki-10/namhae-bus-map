"""Single-file build and Artifact packaging contracts (standard library only)."""

import importlib.util
from html.parser import HTMLParser
from pathlib import Path
import shutil
import tempfile
import unittest
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("build_page", ROOT / "scripts" / "build.py")
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []
        self.declarations = []
        self.scripts = []
        self.stylesheets = []
        self.script_count = 0
        self.ids = []
        self.iframes = []

    def handle_decl(self, decl):
        self.declarations.append(decl.lower())

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.tags.append(tag)
        if attrs.get("id"):
            self.ids.append(attrs["id"])
        if tag == "script":
            self.script_count += 1
            if "src" in attrs:
                self.scripts.append(attrs["src"])
        if tag == "link" and "stylesheet" in attrs.get("rel", "").split():
            self.stylesheets.append(attrs.get("href", ""))
        if tag == "iframe":
            self.iframes.append(attrs)


class SingleFileBuildTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.output_path = self.folder / "nested" / "namhae-bus.html"
        self.output = BUILDER.build(ROOT, self.output_path)
        self.page = PageParser()
        self.page.feed(self.output)

    def test_artifact_fragment_and_placeholders(self):
        self.assertTrue(self.output.startswith("<title>남해 버스 지도</title>\n"))
        self.assertIn('<meta name="claude:viewport-fit-sides" content="cover">', self.output)
        for placeholder in ("/*DATA*/", "/*ENGINE*/", "/*APP*/"):
            self.assertNotIn(placeholder, self.output)
        for tag in ("html", "head", "body"):
            self.assertNotIn(tag, self.page.tags)
        self.assertFalse(any("doctype" in value for value in self.page.declarations))
        self.assertIn("window.NAMHAE_DATA = ", self.output)
        self.assertIn("window.NamhaeBus.engine = ", self.output)
        self.assertEqual(self.page.script_count, 4)

    def test_external_resources(self):
        self.assertEqual(self.page.scripts, [LEAFLET])
        self.assertLess(self.output.index('src="' + LEAFLET), self.output.index("window.NAMHAE_DATA = "))
        self.assertTrue(self.page.stylesheets)
        for url in self.page.stylesheets:
            self.assertEqual(urlsplit(url).scheme, "https")
            self.assertEqual(urlsplit(url).netloc, "fonts.googleapis.com")
        self.assertNotIn('<img', self.output.lower())

    def test_utf8_lf_and_stable_control_ids(self):
        raw = self.output_path.read_bytes()
        self.assertEqual(raw.decode("utf-8"), self.output)
        self.assertNotIn(b"\r", raw)
        self.assertEqual(len(self.page.ids), len(set(self.page.ids)))
        for control_id in ("from-stop", "to-stop", "swap-stops", "departure-time", "time-now", "locate-me", "fit-map"):
            self.assertIn(control_id, self.page.ids)

    def test_preview_wraps_the_same_fragment(self):
        preview_path = self.folder / "preview" / "preview.html"
        preview = BUILDER.build_preview(ROOT, preview_path)
        self.assertTrue(preview.startswith("<!doctype html>"))
        self.assertIn("<meta charset=utf8>", preview)
        self.assertIn("<title>남해 버스 지도</title>", preview)
        self.assertIn(self.output, preview)
        self.assertTrue(preview.endswith("</body></html>\n"))
        raw = preview_path.read_bytes()
        self.assertEqual(raw.decode("utf-8"), preview)
        self.assertNotIn(b"\r", raw)

    def test_site_is_full_document(self):
        site_path = self.folder / "site" / "index.html"
        site = BUILDER.build_site(ROOT, site_path)
        self.assertEqual(site_path.read_bytes(), site.encode("utf-8"))
        self.assertTrue(site.startswith("<!doctype html>"))
        self.assertRegex(site, r'^<!doctype html>\s*<html lang="ko">\s*<head>')
        head, body = site.split("</head>", 1)
        self.assertTrue(body.lstrip().startswith("<body>"))
        self.assertEqual(head.count("<title>"), 1)
        self.assertIn("<title>남해 버스 지도</title>", head)
        self.assertIn('<meta charset="utf-8">', head)
        self.assertIn('<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">', head)
        self.assertIn('<meta name="claude:viewport-fit-sides" content="cover">', head)
        self.assertNotIn("<title", body)
        self.assertNotIn("claude:viewport-fit-sides", body)

    def test_ui_test_hosts_the_site_in_a_360px_iframe(self):
        wrapper_path = self.folder / "build" / "ui-test.html"
        wrapper = BUILDER.build_ui_test(ROOT, wrapper_path)
        self.assertEqual(wrapper_path.read_bytes(), wrapper.encode("utf-8"))

        page = PageParser()
        page.feed(wrapper)
        self.assertIn("ui-result", page.ids)
        self.assertEqual(len(page.iframes), 1)
        frame = page.iframes[0]
        self.assertEqual((frame.get("width"), frame.get("height")), ("360", "800"))
        app = wrapper_path.with_name(frame["src"]).read_text(encoding="utf-8")
        site = BUILDER.build_site(ROOT, self.folder / "site" / "index.html")
        prefix, suffix = site.rsplit("</body>", 1)
        checks = (ROOT / "tests" / "ui.checks.js").read_text(encoding="utf-8")
        self.assertEqual(app, prefix + '<script>\n' + checks.replace("</", "<\\/") + '</script>\n</body>' + suffix)

    def fixture_repo(self):
        fixture = self.folder / "fixture"
        for name in ("src", "scripts", "data"):
            (fixture / name).mkdir(parents=True, exist_ok=True)
        for path in ("src/index.html", "src/app.js", "src/engine.js", "scripts/emit_data_js.py", "data/timetables.json", "data/stops.json"):
            shutil.copyfile(ROOT / path, fixture / path)
        return fixture

    def test_every_insertion_escapes_script_end_tags(self):
        fixture = self.fixture_repo()
        for path in ("src/engine.js", "src/app.js"):
            with (fixture / path).open("a", encoding="utf-8") as stream:
                stream.write('\n// </ScRiPt><p>injected</p>\n')
        (fixture / "data/stops.json").write_text('[{"name":"</script><p>data</p>"}]', encoding="utf-8")
        output = BUILDER.build(fixture, self.folder / "escaped.html")
        self.assertIn('<\\/script><p>data<\\/p>', output)
        self.assertEqual(output.count('<\\/ScRiPt><p>injected<\\/p>'), 2)
        parsed = PageParser()
        parsed.feed(output)
        self.assertEqual(parsed.script_count, 4)

    def test_missing_or_remaining_placeholder_fails_loudly(self):
        fixture = self.fixture_repo()
        template = fixture / "src/index.html"
        template.write_text(template.read_text(encoding="utf-8").replace("/*APP*/", ""), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Expected exactly one /\\*APP\\*/"):
            BUILDER.build(fixture, self.folder / "missing.html")
        shutil.copyfile(ROOT / "src/index.html", template)
        (fixture / "src/app.js").write_text("/*DATA*/", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Unreplaced placeholder"):
            BUILDER.build(fixture, self.folder / "remaining.html")


class PagesWorkflowTest(unittest.TestCase):
    def test_pages_workflow(self):
        workflow = (ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
        self.assertRegex(workflow, r"(?m)^  pull_request:$")
        self.assertRegex(workflow, r"(?m)^  push:\n    branches:\n      - main$")
        self.assertIn('python -I -m unittest discover -s tests -p "test_*.py"', workflow)
        self.assertIn("python -I scripts/build.py", workflow)
        self.assertRegex(workflow, r"uses: actions/upload-pages-artifact@\S+\n +with:\n +path: site/?\n")
        self.assertIn("uses: actions/deploy-pages@", workflow)
        main_only = r"(?m)^    if: github\.event_name == 'push' && github\.ref == 'refs/heads/main'$"
        # Upload and deploy live in separate jobs: a same-job deploy can miss a
        # just-uploaded artifact, and re-running it uploads a duplicate.
        build = workflow.split("\n  build:\n", 1)[1].split("\n  deploy:\n", 1)[0]
        self.assertRegex(build, main_only)
        self.assertRegex(build, r"(?m)^    needs: test$")
        self.assertIn("python -I scripts/build.py", build)
        self.assertIn("uses: actions/upload-pages-artifact@", build)
        self.assertNotIn("pages: write", build)
        deploy = workflow.split("\n  deploy:\n", 1)[1]
        self.assertRegex(deploy, main_only)
        self.assertRegex(deploy, r"(?m)^    needs: build$")
        self.assertRegex(
            deploy, r"(?m)^    concurrency:\n      group: pages\n      cancel-in-progress: false$"
        )
        self.assertIn("pages: write", deploy)
        self.assertIn("id-token: write", deploy)
        self.assertIn("uses: actions/deploy-pages@", deploy)
        self.assertNotIn("upload-pages-artifact", deploy)


if __name__ == "__main__":
    unittest.main(verbosity=2)
