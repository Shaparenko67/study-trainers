#!/usr/bin/env python3
"""Real local Git and loopback HTTP regression, with optional isolated Chrome.

CHROMIUM=/path/to/chromium KATEX_DIST=/path/to/katex-0.16.9/dist
NODE_PATH=/path/to/node_modules python tests/local-preview.test.py
PREVIEW_IMPL optionally points to integrated tools/local-preview.py while
testing a sibling test-only branch. No remote fetch or user profile is used.
"""
import contextlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from html.parser import HTMLParser
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlsplit

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
IMPLEMENTATION = Path(os.environ.get("PREVIEW_IMPL", ROOT / "tools/local-preview.py"))
spec = importlib.util.spec_from_file_location("local_preview", IMPLEMENTATION)
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)
PREFIX = preview.PREFIX


class Markup(HTMLParser):
    """Actual tags and raw script text, not markup-looking teaching strings."""
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.tags, self.scripts = [], []
        self.current_script = None
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.tags.append((tag, attrs))
        if tag == "script":
            self.current_script = [attrs, ""]
            self.scripts.append(self.current_script)

    def handle_endtag(self, tag):
        if tag == "script":
            self.current_script = None

    def handle_data(self, data):
        if self.current_script is not None:
            self.current_script[1] += data

    def attributes(self, tag):
        return [attrs for name, attrs in self.tags if name == tag]

    def inline(self):
        return [(attrs, data) for attrs, data in self.scripts if "src" not in attrs]


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.DEVNULL).decode().strip()


def write_files(repo, files):
    for name, value in files.items():
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value, encoding="utf-8")


def commit(repo, message):
    git(repo, "add", ".")
    git(repo, "commit", "-qm", message)
    return git(repo, "rev-parse", "HEAD")


def fixture_html(version):
    return f'''<!doctype html><html lang="ru"><head>
<link rel="stylesheet" href="../shared/theme.css?v=1&amp;keep=yes">
<link rel="preload" as="script" href="../shared/contract.js?v=1">
<script src="../shared/contract.js?v=1"></script>
<script src="grade-storage.js?v=1"></script>
<script src="../shared/voice.js?v=1"></script>
</head><body><h1>Учебная карточка {version}</h1><p id="formula">$x^2+1$</p>
<button id="inline-handler" onclick="window.handlerRan=true">Проверить</button>
<script>
const teaching = "<script type='text/plain'>";
window.expected = {json.dumps(version)};
window.teaching = teaching;
window.race = [window.expected, window.sharedVersion, window.subjectVersion];
</script></body></html>'''


def fixture_files(version):
    return {
        "diffeq/index.html": fixture_html(version),
        "diffeq/grade-storage.js": f"window.subjectVersion={json.dumps(version)};",
        "account/index.html": '<html><head><script src="account-local.js?v=1"></script></head><body>Аккаунт</body></html>',
        "account/account-local.js": f"window.accountVersion={json.dumps(version)};",
        "archive/index.html": '<html><head><link rel="stylesheet" href="archive-local.css?v=1"></head><body>Архив</body></html>',
        "archive/archive-local.css": f"body{{--archive-version:{json.dumps(version)}}}",
        "archive/files/not-executable.js": f"// document attachment {version}",
        "shared/contract.js": f"window.sharedVersion={json.dumps(version)};",
        "shared/theme.css": f"body{{--snapshot-version:{json.dumps(version)}}}",
        "shared/voice.js": '''const voiceScript=document.currentScript;
window.workerURL=new URL(voiceScript.dataset.workerSrc,voiceScript.src).href;
const worker=new Worker(window.workerURL,{type:"module"});
worker.onmessage=e=>{window.workerVersion=e.data;worker.terminate()};''',
        "shared/voice-worker.js": f"self.postMessage({json.dumps(version)});",
    }


class FixtureSnapshot(preview.Snapshot):
    """Real Git content/ancestor checks with a deterministic fake fetch target."""
    def __init__(self, repo, remote):
        self.remote = remote
        super().__init__(repo)

    def git(self, *args, timeout=8):
        if args and args[0] == "fetch":
            return super().git("update-ref", "refs/remotes/origin/main", self.remote, timeout=timeout)
        return super().git(*args, timeout=timeout)

    def advance(self, revision):
        with self.lock:
            self.remote = revision
            self.last = 0
        self.refresh()


class FixedSnapshot(preview.Snapshot):
    """Actual integrated Git revision, without fetching from GitHub."""
    def __init__(self, repo, revision):
        self.repo = repo
        self.lock = threading.Lock()
        self.last = 0
        self.online = True
        self.revision = revision
        self.pinned = {revision}
        self.files = set()
        self.refresh_tree()

    def refresh(self):
        pass


class RaceHandler(preview.Handler):
    """Advance main between serving old HTML and the first asset request."""
    def do_GET(self):
        path = urlsplit(self.path).path
        if path.startswith(PREFIX + "shared/") or path.startswith(PREFIX + "diffeq/grade-storage.js"):
            with self.server.race_lock:
                if self.server.advance_to:
                    revision = self.server.advance_to
                    self.server.advance_to = None
                    self.server.snapshot.advance(revision)
        super().do_GET()


@contextlib.contextmanager
def running_server(snapshot, vendor=None, advance_to=None):
    handler = RaceHandler if advance_to else preview.Handler
    server = preview.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.snapshot = snapshot
    server.vendor = vendor or {}
    server.race_lock = threading.Lock()
    server.advance_to = advance_to
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=3)


def request(base, target, method="GET"):
    addr = urlsplit(base)
    conn = HTTPConnection(addr.hostname, addr.port, timeout=8)
    try:
        conn.request(method, target)
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        conn.close()


def request_url(base, absolute):
    parts = urlsplit(absolute)
    return request(base, parts.path + ("?" + parts.query if parts.query else ""))


def assets(source, base):
    marked = Markup(source)
    return {urlsplit(attrs[key]).path.rsplit("/", 1)[-1]: urljoin(base, attrs[key])
            for tag, key in [("script", "src"), ("link", "href")]
            for attrs in marked.attributes(tag) if key in attrs}


class PinningAndCspTests(unittest.TestCase):
    def test_asset_queries_and_worker_pin_are_precise(self):
        rev = "a" * 40
        source = '''<html><head><script src="../shared/voice.js?v=1&amp;rev=old&amp;keep=x#frag"></script>
<link rel="stylesheet" href="../shared/theme.css?v=2&amp;flag=">
<script src="../shared/vendor/katex-0.16.9/katex.min.js"></script>
<script src="https://cdn.example.org/public.js?v=5"></script>
<script>const teaching = "<link href='theme.css'>";</script></head><body>Учебный материал</body></html>'''
        pinned = preview.pin_shared_assets(source, "diffeq/index.html", rev)
        parsed = Markup(pinned)
        voice = parsed.attributes("script")[0]
        voice_url = urlsplit(voice["src"])
        self.assertEqual(parse_qs(voice_url.query), {"v": ["1"], "keep": ["x"], "rev": [rev]})
        self.assertEqual(voice_url.fragment, "frag")
        self.assertEqual(voice["data-worker-src"], "voice-worker.js?rev=" + rev)
        self.assertEqual(parse_qs(urlsplit(parsed.attributes("link")[0]["href"]).query, keep_blank_values=True),
                         {"v": ["2"], "flag": [""], "rev": [rev]})
        self.assertEqual(parsed.attributes("script")[1]["src"], "../shared/vendor/katex-0.16.9/katex.min.js")
        self.assertEqual(parsed.attributes("script")[2]["src"], "https://cdn.example.org/public.js?v=5")
        self.assertEqual(Markup(source).inline(), parsed.inline())
        self.assertIn("Учебный материал", pinned)

    def test_nonce_matches_policy_without_changing_lesson_script_text(self):
        source = """<!doctype html><html><head><script src='external.js'></script>
<link rel='stylesheet' href='katex.css' media="print" onload="this.media='all'"></head><body>
<pre>&lt;script&gt;пример&lt;/script&gt;</pre><script type='module'>const text = "<script type='text/plain'>";</script>
<script>const f = '$x^2+1$';</script></body></html>"""
        secured = preview.secure_trainer(source)
        parsed = Markup(secured)
        csp = next(a["content"] for a in parsed.attributes("meta") if a.get("http-equiv") == "Content-Security-Policy")
        nonce = re.search(r"'nonce-([^']+)'", csp).group(1)
        for directive in ("script-src-attr 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"):
            self.assertIn(directive, csp)
        self.assertNotIn("nonce", parsed.attributes("script")[0])
        self.assertTrue(all(attrs.get("nonce") == nonce for attrs, _ in parsed.inline()))
        self.assertEqual([body for _, body in Markup(source).inline()], [body for _, body in parsed.inline()])
        self.assertIn("<pre>&lt;script&gt;пример&lt;/script&gt;</pre>", secured)
        self.assertEqual(parsed.attributes("link")[0]["media"], "all")
        self.assertNotIn("onload", parsed.attributes("link")[0])
        self.assertNotEqual(secured, preview.secure_trainer(source), "nonce must change on each response")

    def test_actual_lesson_banks_survive_security_and_asset_rewrite(self):
        rev = git(ROOT, "rev-parse", "HEAD")
        for subject in ("matan", "diffeq", "mots", "electrical", "scilab", "java", "glossary"):
            with self.subTest(subject=subject):
                original = (ROOT / subject / "index.html").read_text(encoding="utf-8")
                output = preview.secure_trainer(preview.pin_shared_assets(original, subject + "/index.html", rev))
                self.assertEqual([body for _, body in Markup(original).inline()],
                                 [body for _, body in Markup(output).inline()])


class SnapshotHttpTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="local-preview-fixture-")
        self.repo = Path(self.temp.name)
        git(self.repo, "init", "-q", "-b", "main")
        git(self.repo, "config", "user.name", "Fixture")
        git(self.repo, "config", "user.email", "fixture@example.invalid")
        write_files(self.repo, fixture_files("old"))
        self.old = commit(self.repo, "public old")
        write_files(self.repo, fixture_files("new"))
        self.new = commit(self.repo, "public new")
        git(self.repo, "switch", "-qc", "private", self.old)
        write_files(self.repo, {"shared/contract.js": "window.sharedVersion='PRIVATE FIXTURE';", "shared/private.js": "// private fixture"})
        self.private = commit(self.repo, "unrelated private fixture")
        git(self.repo, "switch", "-q", "main")
        git(self.repo, "update-ref", "refs/remotes/origin/main", self.old)
        self.snapshot = FixtureSnapshot(self.repo, self.old)

    def tearDown(self):
        self.temp.cleanup()

    def test_old_html_shared_assets_remain_pinned_after_refresh(self):
        with running_server(self.snapshot) as base:
            target = PREFIX + "diffeq/"
            status, headers, body = request(base, target)
            self.assertEqual(status, 200)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertEqual(headers["X-Study-Revision"], self.old)
            old = body.decode()
            links = assets(old, base + target)
            voice = next(a for a in Markup(old).attributes("script") if "voice.js" in a.get("src", ""))
            worker = urljoin(links["voice.js"], voice["data-worker-src"])
            self.snapshot.advance(self.new)
            status, meta_headers, meta = request(base, "/__study_revision")
            self.assertEqual(status, 200)
            self.assertEqual(meta_headers["Cache-Control"], "no-store")
            self.assertEqual(json.loads(meta)["revision"], self.new)
            for url in (links["theme.css"], links["contract.js"], worker):
                with self.subTest(asset=url):
                    status, headers, data = request_url(base, url)
                    self.assertEqual(status, 200)
                    self.assertEqual(headers["X-Study-Revision"], self.old)
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assertIn(b"old", data)
            status, headers, body = request(base, target)
            self.assertEqual(headers["X-Study-Revision"], self.new)
            self.assertIn("Учебная карточка new", body.decode())
            new_links = assets(body.decode(), base + target)
            self.assertIn(self.new, new_links["contract.js"])
            self.assertIn(b"new", request_url(base, new_links["contract.js"])[2])
            self.assertIn(b"new", request(base, PREFIX + "shared/contract.js")[2])
            self.assertEqual(request(base, PREFIX + "shared/contract.js?rev=" + self.old, "HEAD")[1]["X-Study-Revision"], self.old)

    def test_subject_account_archive_assets_are_also_pinned(self):
        with running_server(self.snapshot) as base:
            paths = [("diffeq/", "grade-storage.js"), ("account/", "account-local.js"), ("archive/", "archive-local.css")]
            old_urls = {}
            for subject, file in paths:
                status, _, body = request(base, PREFIX + subject)
                self.assertEqual(status, 200)
                old_urls[file] = assets(body.decode(), base + PREFIX + subject)[file]
            self.snapshot.advance(self.new)
            for name, url in old_urls.items():
                with self.subTest(asset=name):
                    self.assertEqual(parse_qs(urlsplit(url).query).get("rev"), [self.old])
                    status, headers, data = request_url(base, url)
                    self.assertEqual(status, 200)
                    self.assertEqual(headers["X-Study-Revision"], self.old)
                    self.assertIn(b"old", data)
            # Archive documents must never become historical executable assets.
            attachment = request(base, PREFIX + "archive/files/not-executable.js?rev=" + self.old)
            self.assertTrue(attachment[0] == 404 or (attachment[1].get("X-Study-Revision") == self.new and b"new" in attachment[2]))

    def test_unknown_private_and_non_public_revision_queries_rejected(self):
        self.snapshot.advance(self.new)
        with running_server(self.snapshot) as base:
            for rev in (self.private, "f" * 40, "HEAD", "../private"):
                with self.subTest(rev=rev):
                    status, _, data = request(base, PREFIX + "shared/contract.js?rev=" + rev)
                    self.assertEqual(status, 404)
                    self.assertNotIn(b"PRIVATE FIXTURE", data)
            self.assertEqual(request(base, PREFIX + "diffeq/grade-storage.js?rev=" + self.private)[0], 404)
            self.assertEqual(request(base, PREFIX + "shared/private.js?rev=" + self.private)[0], 404)
            self.assertEqual(request(base, PREFIX + "shared/../.git/config?rev=" + self.old)[0], 404)
            self.assertEqual(request(base, PREFIX + "shared/%2e%2e/.git/config")[0], 404)
        restarted = FixtureSnapshot(self.repo, self.new)
        self.assertNotIn(self.old, restarted.pinned)
        body, actual = restarted.content("shared/contract.js", self.old)
        self.assertEqual(actual, self.old)
        self.assertIn(b"old", body)
        self.assertIsNone(restarted.content("shared/contract.js", self.private)[0])

    @unittest.skipUnless(os.environ.get("CHROMIUM"), "Set CHROMIUM and NODE_PATH for real headless browser")
    def test_real_browser_race_with_csp_and_pinned_voice_worker(self):
        with running_server(self.snapshot, advance_to=self.new) as base:
            run_browser(BROWSER_FIXTURE, base + PREFIX + "diffeq/", self.old)
        self.assertEqual(self.snapshot.state()["revision"], self.new)


BROWSER_FIXTURE = r'''
const assert=require("node:assert/strict"),{chromium}=require("playwright");
(async()=>{const url=process.argv[1],rev=process.argv[2];const b=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true,args:["--no-sandbox"]});
try{const p=await b.newPage();const errors=[];p.on("pageerror",e=>errors.push(e.message));
await p.goto(url,{waitUntil:"domcontentloaded"});await p.waitForFunction(()=>window.race&&window.workerVersion);
assert.deepEqual(await p.evaluate(()=>window.race),["old","old","old"]);
assert.equal(await p.evaluate(()=>window.workerVersion),"old");assert.ok((await p.evaluate(()=>window.workerURL)).includes("rev="+rev));
assert.equal(await p.evaluate(()=>window.teaching),"<script type='text/plain'>");
assert.equal((await p.evaluate(()=>getComputedStyle(document.body).getPropertyValue("--snapshot-version"))).trim(),'"old"');
await p.locator("#inline-handler").click();assert.equal(await p.evaluate(()=>window.handlerRan),undefined);
assert.deepEqual(errors,[]);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
'''

BROWSER_REAL = r'''
const assert=require("node:assert/strict"),{chromium}=require("playwright");
(async()=>{const url=process.argv[1];const b=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true,args:["--no-sandbox"]});
try{const p=await b.newPage({viewport:{width:390,height:844}});const errors=[],requests=[];
p.on("pageerror",e=>errors.push(e.message));p.on("request",r=>requests.push(r.url()));
// No sign-in, model/telemetry/font CDN or external networking is needed.
await p.route("**/*",r=>r.request().url().startsWith(new URL(url).origin)?r.continue():r.abort());
await p.goto(url,{waitUntil:"domcontentloaded"});await p.waitForFunction(()=>window.TrainerView?.ready===true);
assert.ok(await p.getByRole("heading",{name:/Scilab: тренажёр/}).isVisible());
assert.equal(await p.evaluate(()=>window.katex?.version),"0.16.9");
await p.getByRole("tab",{name:/^Задачи/}).click();await p.getByRole("button",{name:/^G2 ·/}).click();
assert.ok(await p.locator("#tkcard .katex").count()>0);await p.locator("#tkcard [data-r=help]").click();
assert.equal(await p.locator("#tkcard [data-r=help]").getAttribute("aria-pressed"),"true");
assert.ok(requests.some(r=>r.includes("/shared/vendor/katex-0.16.9/katex.min.js")));
assert.deepEqual(errors,[]);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
'''


def run_browser(code, *args):
    result = subprocess.run(["node", "-e", code, *args], cwd=ROOT, env=os.environ.copy(), text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=75)
    if result.returncode:
        raise AssertionError(result.stdout)


class ActualTrainerBrowserTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("CHROMIUM") and os.environ.get("KATEX_DIST"),
                         "Set CHROMIUM, NODE_PATH and KATEX_DIST for real integrated trainer")
    def test_real_scilab_through_local_preview(self):
        dist = Path(os.environ["KATEX_DIST"])
        files = [dist / "katex.min.css", dist / "katex.min.js", dist / "contrib/auto-render.min.js", *list((dist / "fonts").glob("*"))]
        vendor = {"shared/vendor/katex-0.16.9/" + p.relative_to(dist).as_posix(): p.read_bytes() for p in files if p.is_file()}
        self.assertIn("shared/vendor/katex-0.16.9/fonts/KaTeX_Main-Regular.woff2", vendor)
        revision = os.environ.get("PREVIEW_SNAPSHOT_SHA", git(ROOT, "rev-parse", "HEAD"))
        with running_server(FixedSnapshot(ROOT, revision), vendor=vendor) as base:
            run_browser(BROWSER_REAL, base + PREFIX + "scilab/")


if __name__ == "__main__":
    unittest.main(verbosity=2)
