#!/usr/bin/env python3
"""Real browser regression for MOTS ticket codes; uses an isolated headless Chrome profile."""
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
                    return js("return JSON.parse(localStorage.getItem(arguments[0]))", HISTORY)

                def journal():
                    return js("return JSON.parse(localStorage.getItem(arguments[0])||'{}')", JOURNAL)

                def code(value):
                    js("document.querySelector('#ticket-code-disclosure').open=true;document.querySelector('#ticket-code').value=arguments[0];document.querySelector('#ticket-code-form button').click()",value)

                def click(selector):
                    js("document.querySelector(arguments[0]).click()", selector)

                def entries():
                    return js("return [...document.querySelectorAll('#paper article')].map(e=>e.dataset.ticketEntry)")

                allcards=[]
                for nums in [range(1,31),range(31,54)]:
                    load("-".join("Z"+str(i) for i in nums))
                    assert entries()==["p:З"+str(i) for i in nums],(entries(),js("return document.querySelector('#ticket-code-error').textContent"),js("return location.href"))
                    js("document.querySelectorAll('#paper article details[data-trainer-fold]').forEach(e=>e.open=true)")
                    rows=js(r'''return [...document.querySelectorAll('#paper article')].map(a=>{const b=[...a.querySelectorAll('button[data-proof-note]')].filter(e=>/^\d+$/.test(e.dataset.proofNote));return {id:a.dataset.ticketEntry,count:b.length,missing:b.filter(e=>!e.closest('.proof-with-notes')?.querySelector('.proof-note-bank')?.querySelector('[data-note="'+e.dataset.proofNote+'"]')).length,titles:[...new Set(b.map(e=>e.getAttribute('aria-label')))],errors:a.querySelectorAll('.katex-error').length}})''')
                    assert all(not x['missing'] and x['errors']==0 for x in rows),[x for x in rows if x['missing'] or x['errors']]
                    assert js("return document.documentElement.scrollWidth <= innerWidth+1")
                    allcards+=rows
                uncovered=[x['id'] for x in allcards if not x['count']]
                assert uncovered==['p:З16'],uncovered
                assert len(set(t for x in allcards for t in x['titles']))==51
                prefix='#paper article[data-ticket-entry="p:З40"]'
                for area in ['.solution','[data-trainer-fold=steps]','.hint']:
                    found=js("return [...document.querySelectorAll(arguments[0])] .map(e=>[e.textContent,e.getAttribute('aria-label')])",prefix+' '+area+' button[data-proof-note]')
                    assert ['1','Градиент'] in found and ['2','Матрица Гессе (гессиан)'] in found,found
                click(prefix+' [data-trainer-fold=steps] [aria-label="Матрица Гессе (гессиан)"]')
                assert js("return document.querySelector('.proof-note-dialog').open && document.querySelector('.proof-note-title').textContent.includes('Матрица Гессе')")
                assert js("return document.querySelectorAll('.proof-note-dialog .katex').length>=3 && document.querySelector('.proof-note-content').textContent.includes('В этой задаче:')")
                assert js("return document.querySelector('.proof-note-dialog').getBoundingClientRect().width <= innerWidth && document.querySelector('.proof-note-dialog').getBoundingClientRect().height <= innerHeight")
                assert js("return document.querySelector('.proof-note-content a').href.endsWith('#page=1')")
                click('.proof-note-close')
                click(prefix+' .hint [aria-label="Градиент"]')
                assert js("return !document.querySelector('.proof-note-content').textContent.includes('В этой задаче:')")
                click('.proof-note-close')
                click(prefix+' [data-trainer-fold=steps] [aria-label="Градиент"]')
                assert js("return document.querySelector('.proof-note-content').textContent.includes('В этой задаче:')")
                click('.proof-note-close')
                click(prefix+' .optimization-note > .proof-footnote')
                assert js("return document.querySelector('.proof-note-title').textContent.includes('Аналитическая')")
                click('.proof-note-content [data-proof-note="1"][aria-label="Градиент"]')
                assert js("return document.querySelector('.proof-note-title').textContent==='Градиент'")
                click('.proof-note-close')
                assert js("return document.querySelector('.proof-note-dialog').open && document.querySelector('.proof-note-title').textContent.includes('Аналитическая')")
                click('.proof-note-close')
                click(prefix+' [data-trainer-fold=steps] [aria-label="Матрица Гессе (гессиан)"]')
                click('.proof-note-content [data-mots-note-card="Т37"]')
                assert js("return !document.querySelector('#study').hidden && document.querySelector('#view .meta').textContent.includes('Т37')")
                time.sleep(.25)
                request("POST",endpoint+"/back",{})
                wait("!document.querySelector('#exam').hidden && document.querySelectorAll('#paper article').length===23")
                saved={k:js("return document.querySelector(arguments[0]).innerHTML",prefix+' '+k) for k in ['.hint','.answer','[data-trainer-fold=steps]']}
                js("Array.from(document.querySelectorAll('#tabs button')).find(b=>b.textContent==='Задачи').click();document.querySelector('#search').value='З40';document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))")
                assert js("return document.querySelector('#view .meta').textContent.includes('№40')")
                assert saved=={k:js("return document.querySelector(arguments[0]).innerHTML",'#view article '+k) for k in saved}
                js("Array.from(document.querySelectorAll('#tabs button')).find(b=>b.textContent==='Теория').click();document.querySelector('#search').value='Т38';document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))")
                js("document.querySelectorAll('#view article details').forEach(e=>e.open=true)")
                click('#view [aria-label="Строгая унимодальность"]')
                assert js("return document.querySelector('.proof-note-content').textContent.includes('единственный экстремум')")
                click('.proof-note-close')
                print(f"MOTS 53 cards, 52 annotated, 51 concepts, Z40 popups/algorithm/crossref and parity at {width}×{height}")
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
