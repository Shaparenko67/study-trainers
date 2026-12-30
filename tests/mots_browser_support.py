"""Pinned KaTeX and strict route readiness for the MOTS WebDriver tests."""
import http.server
import json
import os
from pathlib import Path
import time
from urllib.parse import quote

PREFIX = Path("shared/vendor/katex-0.16.9")
ROOT = Path(__file__).resolve().parents[1]
DIST = Path(os.environ.get("KATEX_DIST") or os.environ.get("KATEX_VENDOR_DIR") or ROOT / PREFIX).resolve()


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def translate_path(self, path):
        prefix = "/study-trainers/session/"
        if path.startswith(prefix):
            path = "/" + path[len(prefix):]
        filename = Path(super().translate_path(path))
        try:
            suffix = filename.relative_to(Path(self.directory) / PREFIX)
        except ValueError:
            return str(filename)
        return str(DIST / suffix)


def require_katex():
    if not all((DIST / f).is_file() for f in ("katex.min.js", "katex.min.css")):
        raise RuntimeError(f"Pinned KaTeX 0.16.9 missing at {DIST}; set KATEX_DIST to its dist directory")


def load_variant(request, endpoint, page, js, code):
    """Never consider the old document's generic `ready` flag a successful navigation."""
    expected = ["p:З" + t[1:] if t.startswith("Z") else "statement:" + ("Т" if t[2] == "T" else "Д") + t[3:] for t in code.split("-")]
    request("POST", endpoint + "/url", {"url": page + "?ticket=" + quote(code)})
    deadline = time.monotonic() + 15
    last = None
    while time.monotonic() < deadline:
        last = js("return {url:location.href,code:new URLSearchParams(location.search).get('ticket'),ready:document.readyState,app:!!window.TrainerView?.ready,exam:document.getElementById('exam')?.hidden===false,math:typeof window.katex==='object',entries:[...document.querySelectorAll('#paper article')].map(e=>e.dataset.ticketEntry),error:document.getElementById('ticket-code-error')?.textContent||'',navigation:performance.getEntriesByType('navigation')[0]?.type}")
        if last["code"] == code and last["ready"] == "complete" and last["app"] and last["exam"] and last["math"] and last["entries"] == expected:
            return
        time.sleep(.1)
    raise AssertionError(f"Explicit variant {code!r} did not open: {json.dumps(last, ensure_ascii=False)}; expected {expected}")
