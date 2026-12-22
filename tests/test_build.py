"""Single-file build and Artifact packaging contracts (standard library only)."""

import hashlib
import importlib.util
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import struct
import tempfile
import unittest
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("build_page", ROOT / "scripts" / "build.py")
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)
ICON_SIZES = {"icon-192.png": 192, "icon-512.png": 512, "apple-touch-icon.png": 180}


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []
        self.declarations = []
        self.scripts = []
        self.stylesheets = []
        self.script_count = 0
        self.ids = []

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
            self.stylesheets.append(attrs)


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
        self.assertTrue(self.output.startswith("<title>남해 버스</title>\n"))
        self.assertIn('<meta name="claude:viewport-fit-sides" content="cover">', self.output)
        for placeholder in ("/*DATA*/", "/*ENGINE*/", "/*KAKAO_KEY*/", "/*APP*/"):
            self.assertNotIn(placeholder, self.output)
        for tag in ("html", "head", "body"):
            self.assertNotIn(tag, self.page.tags)
        self.assertFalse(any("doctype" in value for value in self.page.declarations))
        self.assertIn("window.NAMHAE_DATA = ", self.output)
        self.assertIn("window.NamhaeBus.engine = ", self.output)
        self.assertEqual(self.page.script_count, 4)

    def test_safe_area_and_fragment_spacing(self):
        css = self.output.split("<style>", 1)[1].split("</style>", 1)[0]
        for side in ("top", "right", "bottom", "left"):
            self.assertIn(f"--safe-{side}: env(safe-area-inset-{side}, 0px)", css)
        self.assertIn("padding-block: var(--safe-top) var(--safe-bottom)", css)
        for gap in ("pad", "gap-in"):
            for side in ("left", "right"):
                self.assertIn(f"max(var(--{gap}), var(--safe-{side}))", css)
        self.assertIn("margin-inline: var(--card-gutter)", css)
        self.assertIn("padding-inline: var(--page-gutter)", css)
        self.assertIn("margin-inline: var(--page-gutter)", css)
        frame = css.split("#map-frame.is-full {", 1)[1].split("}", 1)[0]
        button = css.split("#map-frame.is-full #map-full {", 1)[1].split("}", 1)[0]
        dialog = css.split("  dialog {", 1)[1].split("}", 1)[0]
        for side in ("top", "right", "bottom", "left"):
            self.assertIn(f"var(--safe-{side})", frame)
            self.assertIn(f"var(--safe-{side})", dialog)
        for side in ("top", "right"):
            self.assertIn(f"{side}: calc(var(--gap-in) + var(--safe-{side}))", button)
        self.assertIn('[role="tabpanel"] { scroll-margin-top: 100vh; }', css)

    def test_external_resources(self):
        site = PageParser()
        site.feed(BUILDER.build_site(ROOT, self.folder / "site" / "index.html"))
        self.assertEqual(site.stylesheets, self.page.stylesheets)
        for page in (self.page, site):
            self.assertEqual(page.scripts, [], "The map SDK must load only on demand")
            self.assertTrue(page.stylesheets)
            for link in page.stylesheets:
                url = urlsplit(link["href"])
                self.assertEqual(url.scheme, "https")
                self.assertEqual(url.netloc, "fonts.googleapis.com")
                self.assertEqual(link.get("media"), "print")
                self.assertEqual(link.get("onload"), "this.media='all'")
        self.assertNotIn('<img', self.output.lower())
        checks = PageParser()
        checks.feed(BUILDER.build_ui_test(ROOT, self.folder / "ui.html"))
        self.assertEqual(checks.scripts, [])
        self.assertEqual(checks.stylesheets, [])

    def test_worker_source_only_in_ui_test(self):
        site = BUILDER.build_site(ROOT, self.folder / "site" / "index.html")
        ui = BUILDER.build_ui_test(ROOT, self.folder / "ui.html")
        worker = (self.folder / "sw.js").read_text(encoding="utf-8")
        prefix = "window.NAMHAE_WORKER_SOURCE = "
        self.assertEqual(ui.count(prefix), 1)
        source, _ = json.JSONDecoder().raw_decode(ui.split(prefix, 1)[1])
        self.assertEqual(source, worker)
        for output in (site, self.output):
            self.assertNotIn("NAMHAE_WORKER_SOURCE", output)
            self.assertNotIn(json.dumps(worker), output)

    def test_utf8_lf_and_stable_control_ids(self):
        raw = self.output_path.read_bytes()
        self.assertEqual(raw.decode("utf-8"), self.output)
        self.assertNotIn(b"\r", raw)
        self.assertEqual(len(self.page.ids), len(set(self.page.ids)))
        for control_id in ("from-stop", "to-stop", "swap-stops", "departure-time",
                           "time-now", "locate-me", "bus-map", "map-full"):
            self.assertIn(control_id, self.page.ids)

    def test_preview_wraps_the_same_fragment(self):
        preview_path = self.folder / "preview" / "preview.html"
        preview = BUILDER.build_preview(ROOT, preview_path)
        self.assertTrue(preview.startswith("<!doctype html>"))
        self.assertIn("<meta charset=utf8>", preview)
        self.assertIn("<title>남해 버스</title>", preview)
        self.assertIn(self.output, preview)
        self.assertTrue(preview.endswith("</body></html>\n"))
        raw = preview_path.read_bytes()
        self.assertEqual(raw.decode("utf-8"), preview)
        self.assertNotIn(b"\r", raw)

    def test_site_is_full_document(self):
        path = self.folder / "site" / "index.html"
        site = BUILDER.build_site(ROOT, path)
        self.assertTrue(site.startswith('<!doctype html><html lang="ko"><head>'))
        head, body = site.split("</head><body>")
        self.assertIn('<meta charset="utf-8">', head)
        self.assertIn(
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
            head,
        )
        self.assertEqual(head.count("<title>"), 1)
        self.assertIn(self.output.splitlines()[0], head)
        self.assertTrue(self.output.split("<main", 1)[0] in head, "fragment head tags moved out of order")
        parsed = PageParser()
        parsed.feed(body)
        for tag in ("title", "meta", "style", "link"):
            self.assertNotIn(tag, parsed.tags)
        self.assertTrue(body.endswith("</body></html>\n"))
        self.assertEqual(path.read_bytes(), site.encode("utf-8"))

    def assert_icon(self, path, size):
        header = path.read_bytes()[:26]
        self.assertEqual(header[:16], b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
        self.assertEqual(struct.unpack(">II", header[16:24]), (size, size))
        self.assertIn(header[25], (2, 6))  # RGB or RGBA

    def test_make_icons_sizes(self):
        spec = importlib.util.spec_from_file_location("make_icons", ROOT / "scripts" / "make_icons.py")
        icons = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(icons)
        folder = self.folder / "icons"
        paths = icons.make_icons(folder)
        self.assertCountEqual(paths, [folder / name for name in ICON_SIZES])
        for path in paths:
            self.assert_icon(path, ICON_SIZES[path.name])

    def test_site_has_app_files(self):
        folder = self.folder / "site"
        path = folder / "index.html"
        site = BUILDER.build_site(ROOT, path)
        manifest = json.loads((folder / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest, {
            "name": "남해 버스", "short_name": "남해 버스", "lang": "ko",
            "start_url": "./#now", "scope": "./", "display": "standalone",
            "background_color": "#F5F8FC", "theme_color": "#1769E0",
            "icons": [
                {"src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
                {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            ],
        })
        worker = (folder / "sw.js").read_text(encoding="utf-8")
        self.assertNotIn("__CACHE_VERSION__", worker)
        version = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
        self.assertRegex(worker, rf"\bnamhae-bus-{version}\b")
        for name, size in ICON_SIZES.items():
            self.assert_icon(folder / name, size)
            self.assertEqual((folder / name).read_bytes(), (ROOT / "assets" / name).read_bytes())
        head = site.split("</head>", 1)[0]
        for tag in (
            '<link rel="manifest" href="manifest.webmanifest">',
            '<meta name="theme-color" content="#1769E0">',
            '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
            '<meta name="apple-mobile-web-app-capable" content="yes">',
            '<meta name="apple-mobile-web-app-title" content="남해 버스">',
        ):
            self.assertIn(tag, head)
            self.assertNotIn(tag, self.output)

    def test_site_has_kakao_key(self):
        site = BUILDER.build_site(ROOT, self.folder / "site.html")
        config = json.loads((ROOT / "config" / "kakao.json").read_text(encoding="utf-8"))
        app = (ROOT / "src" / "app.js").read_text(encoding="utf-8").replace("</", "<\\/")
        for page in (self.output, site):
            prefix = "<script>window.NAMHAE_KAKAO_KEY = "
            self.assertEqual(page.count(prefix), 1)
            self.assertLess(page.index(prefix), page.index(app))
            value = page.split(prefix, 1)[1].split(";</script>", 1)[0]
            self.assertEqual(json.loads(value), config["javascriptKey"])

    def test_site_has_no_leaflet(self):
        site = BUILDER.build_site(ROOT, self.folder / "site.html")
        for page in (self.output, site):
            self.assertFalse("leaflet" in page.lower())
            self.assertFalse("tile.openstreetmap.org" in page.lower())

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
        self.assertEqual(output.count('<script>window.NAMHAE_KAKAO_KEY = "";</script>'), 1)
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
        workflow = (ROOT / ".github/workflows/pages.yml").read_text(encoding="utf-8")
        header, jobs = workflow.split("\njobs:\n")
        self.assertIn("\non:\n  pull_request:\n  push:\n    branches: [main]\n", header)
        self.assertIn("\npermissions:\n  contents: read\n", header)

        # Split only at job names, keeping step conditions and permissions in their job.
        sections = re.split(r"(?m)^  ([\w-]+):$", jobs)
        self.assertEqual(sections[1::2], ["test", "build", "deploy"])
        test, build, deploy = sections[2::2]
        for job in (test, build):
            self.assertIn("uses: actions/checkout@", job)
            self.assertIn("uses: actions/setup-python@", job)
        for action in re.findall(r"(?m)^ +(?:- )?uses: (.+)$", workflow):
            self.assertRegex(
                action, r"^actions/(checkout|setup-python|upload-pages-artifact|deploy-pages)@v\d+$"
            )

        self.assertIn("    runs-on: ubuntu-latest\n", test)
        self.assertNotIn("\n    if:", test)
        # Check the order too: fonts must be installed before the layout checks.
        steps = [line.strip() for line in test.splitlines()]
        for step in (
            "sudo apt-get update",
            "sudo apt-get install -y fonts-noto-cjk",
            'run: python -I -m unittest discover -s tests -p "test_*.py"',
            "run: CHROME=google-chrome bash scripts/run_js_tests.sh",
            "run: CHROME=google-chrome bash scripts/run_ui_tests.sh",
            "run: REDUCED_MOTION=1 CHROME=google-chrome bash scripts/run_ui_tests.sh",
            "run: CHROME=google-chrome bash scripts/run_pair_check.sh",
        ):
            self.assertIn(step, steps)
            steps = steps[steps.index(step) + 1:]
        self.assertEqual(test.count("bash scripts/run_ui_tests.sh"), 2)
        pair_steps = [step for step in test.split("\n      - ") if "bash scripts/run_pair_check.sh" in step]
        self.assertEqual(len(pair_steps), 1)
        self.assertNotRegex(pair_steps[0], r"(?m)^\s*if:")

        guard = "    if: github.event_name == 'push' && github.ref == 'refs/heads/main'\n"
        for job, needs in ((build, "test"), (deploy, "build")):
            self.assertIn(f"    needs: {needs}\n", job)
            self.assertIn(guard, job)
        self.assertNotRegex(header + test + build, r"\b(?:pages|id-token):\s*write\b")
        self.assertIn("    permissions:\n      pages: write\n      id-token: write\n", deploy)
        self.assertIn("run: python -I scripts/build.py", build)
        self.assertIn("uses: actions/upload-pages-artifact@", build)
        self.assertIn("path: site/\n", build)
        self.assertNotIn("actions/upload-pages-artifact", test + deploy)
        self.assertNotIn("actions/deploy-pages", test + build)
        self.assertIn("concurrency:\n      group: pages\n      cancel-in-progress: false", deploy)
        self.assertIn("environment:\n      name: github-pages", deploy)
        self.assertIn("url: ${{ steps.deployment.outputs.page_url }}", deploy)
        self.assertIn("id: deployment", deploy)
        self.assertIn("uses: actions/deploy-pages@", deploy)


if __name__ == "__main__":
    unittest.main(verbosity=2)
