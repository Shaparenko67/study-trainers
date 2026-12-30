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
                    dest=os.environ.get("MOTS_FOOTNOTE_SHOTS")
                    if dest:
                        out=Path(dest);out.mkdir(parents=True,exist_ok=True)
                        (out/f"{width}x{height}-{name}.png").write_bytes(base64.b64decode(request("GET",endpoint+"/screenshot")))
                def ordinary(mode,query):
                    click(f'#tabs button[data-mode="{mode}"]')
                    js("document.querySelector('#search').value=arguments[0];document.querySelector('#search').dispatchEvent(new Event('input',{bubbles:true}))",query)
                def expand(selector):
                    js("document.querySelector(arguments[0]).open=true",selector)
                load('Z40')
                p40='#paper [data-ticket-entry="p:З40"]'
                expand(p40+' .solution')
                expand(p40+' [data-trainer-fold=steps]')
                heading=p40+' .solution h3:has(sup [aria-label="Градиент"])'
                geom=js(r"""const h=document.querySelector(arguments[0]),b=h.querySelector('sup button'),r=document.createRange(),t=b.closest('sup').previousSibling;r.selectNodeContents(t);const word=r.getBoundingClientRect(),note=b.getBoundingClientRect();return {display:getComputedStyle(h).display,wordBottom:word.bottom,noteBottom:note.bottom,wordRight:word.right,noteLeft:note.left,wordHeight:word.height,noteHeight:note.height}""",heading)
                assert geom['display']=='block' and geom['noteBottom']<geom['wordBottom']-2 and geom['noteHeight']<geom['wordHeight'] and abs(geom['noteLeft']-geom['wordRight'])<6,geom
                js("document.querySelector(arguments[0]).scrollIntoView({block:'center'})",heading);shot('superscript')
                # Same text layout for ordinary paragraphs, with no flex gap.
                expand(p40+' .hint')
                geom=js(r"""const b=document.querySelector(arguments[0]),r=document.createRange(),t=b.closest('sup').previousSibling;r.selectNodeContents(t);const last=[...r.getClientRects()].at(-1),n=b.getBoundingClientRect();return {wordBottom:last.bottom,noteBottom:n.bottom,wordRight:last.right,noteLeft:n.left}""",p40+' .hint sup [aria-label="Градиент"]');assert geom['noteBottom']<geom['wordBottom']-1,geom
                click(p40+' .optimization-note > .proof-footnote')
                parent_title=js("return document.querySelector('.proof-note-title').textContent")
                parent_text=js("return document.querySelector('.proof-note-content').textContent")
                assert 'Аналитическая' in parent_title
                top='.proof-note-content [aria-label="Градиент"]'
                def nested():
                    click(top)
                    assert js("return document.querySelector('.proof-note-title').textContent==='Градиент'")
                def parent():
                    wait("document.querySelector('.proof-note-dialog').open")
                    assert js("return document.querySelector('.proof-note-title').textContent")==parent_title
                    assert js("return document.querySelector('.proof-note-content').textContent")==parent_text
                    assert js("return document.activeElement===document.querySelector(arguments[0])",top)
                # Capture nested dialog, then the restored parent after clicking Close.
                js("document.querySelector('.proof-note-dialog').scrollTop=25")
                scroll=js("return document.querySelector('.proof-note-dialog').scrollTop")
                nested();shot('nested');click('.proof-note-close');parent();shot('parent-restored')
                assert js("return document.querySelector('.proof-note-dialog').scrollTop")==scroll
                nested();request('POST',endpoint+'/actions',{'actions':[{'type':'key','id':'escape','actions':[{'type':'keyDown','value':'\ue00c'},{'type':'keyUp','value':'\ue00c'}]}]});parent()
                nested();request('POST',endpoint+'/actions',{'actions':[{'type':'pointer','id':'mouse','parameters':{'pointerType':'mouse'},'actions':[{'type':'pointerMove','duration':0,'x':1,'y':1},{'type':'pointerDown','button':0},{'type':'pointerUp','button':0}]}]});parent()
                click('.proof-note-close');wait("!document.querySelector('.proof-note-dialog').open")
                assert js("return document.activeElement===document.querySelector(arguments[0])",p40+' .optimization-note > .proof-footnote')
                ordinary(1,'')
                for key in ['star-key','paragraph-key']:
                    click('#'+key)
                    assert js("return document.querySelector('.proof-note-title').children.length===0 && getComputedStyle(document.querySelector('.proof-note-header')).display==='contents'")
                    bounds=js("const b=document.querySelector('.proof-note-close').getBoundingClientRect(),t=document.querySelector('.proof-note-content').getBoundingClientRect();return {b:b.top,t:t.top}")
                    assert abs(bounds['b']-bounds['t'])<15,bounds
                    shot('legend-'+key);click('.proof-note-close')
                print(f'MOTS shared note stack, Close/Escape/backdrop, focus, scroll and superscript layout PASS {width}×{height}')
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
