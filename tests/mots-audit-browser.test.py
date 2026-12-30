#!/usr/bin/env python3
"""Real browser regression for MOTS ticket codes; uses an isolated headless Chrome profile."""
import base64
import contextlib
import functools
import http.server
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from urllib.request import Request, urlopen
from urllib.error import URLError


ROOT = Path(__file__).resolve().parents[1]
CHROME = os.environ.get("CHROME_BINARY") or shutil.which("chromium") or shutil.which("google-chrome") or "/opt/helium-browser-bin/chrome"
DRIVER = os.environ.get("CHROMEDRIVER") or shutil.which("chromedriver") or "/opt/helium-browser-bin/chromedriver"
HISTORY = "trainer-ticket-history-v1:mots"
JOURNAL = "trainers-journal-v1"


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(size):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    page = f"http://127.0.0.1:{server.server_port}/mots/"

    def request(method, path, data=None):
        body = json.dumps(data).encode() if data is not None else None
        with urlopen(Request(base + path, data=body, method=method, headers={"Content-Type": "application/json"}), timeout=30) as resp:
            return json.load(resp)["value"]

    try:
        with tempfile.TemporaryDirectory(prefix="mots-ticket-chrome-") as profile:
            driver = subprocess.Popen([DRIVER, f"--port={port}", "--allowed-ips=127.0.0.1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            session = None
            try:
                for _ in range(50):
                    try:
                        request("GET", "/status")
                        break
                    except URLError:
                        time.sleep(.1)
                width, height = size
                result = request("POST", "/session", {"capabilities": {"alwaysMatch": {"browserName": "chrome", "goog:chromeOptions": {"binary": CHROME, "args": ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--no-sandbox", f"--user-data-dir={profile}", f"--window-size={width},{height}"]}, "goog:loggingPrefs":{"browser":"ALL"}}}})
                session = result["sessionId"]
                endpoint = "/session/" + session
                request("POST", endpoint + "/window/rect", {"width":width,"height":height})

                def js(script, *args):
                    return request("POST", endpoint+"/execute/sync", {"script":script, "args":args})

                def wait(expr):
                    for _ in range(100):
                        value = js("return "+expr)
                        if value:
                            return value
                        time.sleep(.1)
                    raise AssertionError("waiting for "+expr)

                def load(code):
                    from urllib.parse import quote
                    request("POST", endpoint+"/url", {"url":page+"?ticket="+quote(code)})
                    wait("window.TrainerView?.ready && !document.getElementById('exam').hidden")

                def history():
                    return js("return TrainerVariants.create({slug:'mots',resolveEntry:e=>e,codeFor:es=>es.map(e=>e.id).join('-')}).state", HISTORY)

                def journal():
                    return js("return JSON.parse(localStorage.getItem(arguments[0])||'{}')", JOURNAL)

                def code(value):
                    js("document.querySelector('#ticket-code-disclosure').open=true;document.querySelector('#ticket-code').value=arguments[0];document.querySelector('#ticket-code-form button').click()",value)

                def click(selector):
                    js("document.querySelector(arguments[0]).click()", selector)

                def entries():
                    return js("return [...document.querySelectorAll('#paper article')].map(e=>e.dataset.ticketEntry)")

                def shot(name):
                    dest=os.environ.get("MOTS_AUDIT_SHOTS")
                    if dest:
                        out=Path(dest);out.mkdir(parents=True,exist_ok=True)
                        (out/f"{width}x{height}-{name}.png").write_bytes(base64.b64decode(request("GET",endpoint+"/screenshot")))
                def ordinary(mode,query):
                    click(f'#tabs button[data-mode="{mode}"]')
                    js("document.querySelector('#search').value=arguments[0];document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))",query)
                def expand(selector):
                    js("document.querySelector(arguments[0]).open=true",selector)
                load('Z40-Z48-T:T37-T:T38')
                p40='#paper [data-ticket-entry="p:З40"]'
                expand(p40+' .solution');expand(p40+' [data-trainer-fold=steps]')
                for name,label in [('gradient','Градиент'),('hessian','Матрица Гессе (гессиан)')]:
                    click(p40+' [data-trainer-fold=steps] [aria-label="'+label+'"]')
                    assert js("return document.querySelector('.proof-note-dialog').open")
                    shot(name);click('.proof-note-close')
                p37='#paper [data-ticket-entry="statement:Т37"]'
                expand(p37+' .answer')
                link=p37+' .answer [data-mots-note-card="Т39"]'
                js("document.querySelector(arguments[0]).scrollIntoView({block:'center'})",link)
                shot('t37');click(link)
                assert js("return document.querySelector('#view .meta').textContent.includes('Т39') && !new URLSearchParams(location.search).has('ticket')")
                expand('#view .answer');shot('t39')
                time.sleep(.25);request("POST",endpoint+"/back",{})
                wait("!document.querySelector('#exam').hidden && new URLSearchParams(location.search).get('ticket')==='Z40-Z48-T:T37-T:T38'")
                p48='#paper [data-ticket-entry="p:З48"]';expand(p48+' .solution');expand(p48+' [data-trainer-fold=steps]')
                assert js("return document.querySelector(arguments[0]).textContent.includes('Итог двух шагов')",p48+' .solution')
                js("document.querySelector(arguments[0]).scrollIntoView({block:'center'})",p48+' .solution');shot('fibonacci-z48')
                click(p48+' .optimization-note > .proof-footnote')
                assert js("return document.querySelector('.proof-note-content').textContent.includes('совпала с сохранённой')")
                shot('fibonacci-algorithm');click('.proof-note-close')
                ordinary(1,'З40');assert js("return !new URLSearchParams(location.search).has('ticket')")
                click('#view [data-score="1"]');ordinary(2,'');click('#view [data-score="3"]')
                assert js("return !document.querySelector('#review-undo').hidden")
                request("POST",endpoint+"/refresh",{});wait("window.TrainerView?.ready && !document.querySelector('#review-undo').hidden")
                shot('repeat-undo');click('#review-undo');assert journal()['motsRatings']['З40']==1
                click('#view [data-score="3"]')
                js("const j=JSON.parse(localStorage.getItem(arguments[0]));j.motsRatings['З40']=2;j.motsRatingVersions['З40']='other-tab-revision';localStorage.setItem(arguments[0],JSON.stringify(j))",JOURNAL)
                click('#review-undo');assert journal()['motsRatings']['З40']==2
                click('#tabs button[data-mode="3"]');wait("new URLSearchParams(location.search).has('ticket')")
                score=p40+' [data-score="3"]';before=journal();attempt=history()['active']
                def fail_history_once():
                    js("const key=arguments[0],original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith(key+':op:')){Storage.prototype.setItem=original;throw Error('simulated')}return original.call(this,k,v)}",HISTORY)
                fail_history_once();click(score);assert journal()==before and history()['active']==attempt
                click(score);assert journal()['motsRatings']['З40']==3 and history()['active']['results']['p:З40']['grade']==2
                rated=journal();rated_attempt=history()['active'];fail_history_once();click(p40+' [data-undo-grade]');assert journal()==rated and history()['active']==rated_attempt
                click(p40+' [data-undo-grade]');assert journal()['motsRatings']['З40']==2 and 'p:З40' not in history()['active']['results']
                assert js("return document.documentElement.scrollWidth <= innerWidth+1")
                print(f'MOTS audit actual browser {width}×{height}: source methods, Fibonacci terminal, URL, persisted review undo, scoped transaction rollback and retry PASS')
            finally:
                if session:
                    with contextlib.suppress(Exception):
                        request("DELETE","/session/"+session)
                driver.terminate()
                with contextlib.suppress(subprocess.TimeoutExpired):
                    driver.wait(timeout=5)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    for viewport in [(1280,900),(390,844)]:
        run(viewport)
