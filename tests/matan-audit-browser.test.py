#!/usr/bin/env python3
"""MatAn regression on the same /study-trainers/session/ projection used in publication.
Requires Python Playwright, Chromium (CHROME_BINARY optional), and KaTeX CDN access.
MATAN_CORE_REF may name the independent shared-core branch before the two fixes merge.
"""
import functools
import http.server
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import threading
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROME = os.environ.get('CHROME_BINARY') or shutil.which('chromium') or shutil.which('google-chrome')
HISTORY = 'trainer-ticket-history-v1:matan'
PROGRESS = 'matan-exam-trainer-2027-v1'

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def run(page):
    screenshots=os.environ.get('MATAN_SCREENSHOT_DIR')
    def shot(name, width):
        if screenshots and page.viewport_size['width']==width:
            output=Path(screenshots);output.mkdir(parents=True,exist_ok=True);page.screenshot(path=output/name)
    page.wait_for_function('()=>window.TrainerView?.ready && !!window.katex', timeout=120000)
    page.locator('[data-th="31"]').click()
    proof = page.locator('#thcard details').filter(has=page.locator('summary', has_text='Доказательство')).first
    proof.locator('summary').click()
    heading = proof.get_by_role('heading', name='3. Коэффициент при синусе')
    heading.scroll_into_view_if_needed()
    assert proof.locator('.katex').count() > 15
    assert proof.locator('.katex-error').count() == 0
    plain = proof.evaluate("e=>{const c=e.cloneNode(true);c.querySelectorAll('.katex,.proof-note-bank').forEach(n=>n.remove());return c.textContent}")
    assert '$' not in plain and '\\int' not in plain and 'нулю' in plain and 'нул3ю' not in plain, plain[-800:]
    assert proof.get_by_role('button', name='Почему синус и косинус ортогональны при любых частотах').count() == 2
    shot('matan-d31-sine-proof.png',1366)
    proof.get_by_role('button', name='Почему остаётся только частота m').last.click()
    assert page.get_by_role('dialog').is_visible()
    page.keyboard.press('Escape')
    page.locator('[data-th="36"]').click()
    refs = page.locator('#thcard .matan-scan-source').first
    assert refs.get_by_role('link', name='Пискунов', exact=False).get_attribute('href').endswith('NGnF1PX5bb55s')
    assert refs.get_by_role('link', name='Тихонов, Самарский', exact=False).get_attribute('href').endswith('pFkSAmhejIbzU')
    assert refs.get_by_role('link', name='Лекция №14', exact=False).get_attribute('href').endswith('#page=3')
    refs.get_by_role('link',name='Тихонов, Самарский',exact=False).click()
    assert page.get_by_role('dialog').get_by_text('Тихонов, Самарский, с. 82',exact=True).is_visible()
    page.keyboard.press('Escape')
    page.locator('[data-th="32"]').click()
    refs=page.locator('#thcard .matan-scan-source').first
    assert refs.get_by_role('link', name='Фихтенгольц', exact=False).get_attribute('href').endswith('4xdJjwkeLXujC')
    assert refs.get_by_role('link', name='Пискунов', exact=False).get_attribute('href').endswith('NGnF1PX5bb55s')
    # Fresh worked example is a genuinely independent attempt; answer and solution are closed.
    page.locator('[data-tab="practice"]').click()
    page.locator('[data-p="A1"]').click()
    assert page.locator('#pcard .problem-answer').get_attribute('open') is None
    assert page.locator('#pcard [data-problem-solution]').get_attribute('open') is None
    assert not page.locator('#nextstep').is_visible()
    page.locator('#pcard').scroll_into_view_if_needed();shot('matan-compact-practice.png',393)
    page.locator('#pcard [data-problem-solution] summary').click()
    assert page.locator('#nextstep').is_visible()
    page.locator('#nextstep').click()
    assert page.locator('#nextstep').inner_text() == 'Подсказка (1/4)'
    assert page.locator('#pcard [data-problem-solution]').get_attribute('open') is not None
    page.locator('#psearch').fill('I9')
    assert page.locator('#pmap [data-p]').count() == 1
    assert page.locator('#pmap [data-p="I9"]').is_visible()
    shot('matan-group-search.png',1366)
    page.locator('#psearch').press('Enter')
    assert page.locator('#pcard [data-problem-solution]').get_attribute('open') is None
    page.locator('#pcard [data-problem-solution] summary').click()
    page.locator('#nextstep').click()
    page.locator('#pcard [data-matan-note-card="36"]').click()
    assert page.locator('[data-return-problem]').is_visible()
    page.locator('[data-return-problem]').scroll_into_view_if_needed();shot('matan-return-from-d36.png',393)
    page.locator('[data-return-problem]').click()
    assert page.locator('#nextstep').inner_text() == 'Подсказка (1/5)'
    assert page.locator('#pcard [data-problem-solution]').get_attribute('open') is not None
    page.locator('#psearch').fill('Тейлор')
    assert page.locator('#pmap [data-p]').count() >= 6
    assert page.locator('#pmap h3', has_text='Тейлор').is_visible()
    page.locator('#psearch').press('Escape')
    assert page.locator('#pmap [data-p]').count() == 66
    # Opening the ticket tab is read-only; user explicitly starts a ticket.
    page.locator('[data-tab="ticket"]').click()
    assert page.locator('#ticket-history-count').inner_text() == '(0)'
    assert page.locator('#ticket-empty').is_visible()
    assert page.locator('#tickets article').count() == 0
    page.locator('#newticket').click()
    assert page.locator('#tickets article').count() == 9
    assert page.locator('#ticket-history-count').inner_text() == '(1)'
    def stored(key):
        return page.evaluate("key=>key.startsWith('trainer-ticket-history')?TrainerVariants.create({slug:'matan',resolveEntry:()=>true,codeFor:es=>es.map(e=>e.id).join('-')}).state:JSON.parse(localStorage.getItem(key))", key)
    def code(value):
        if page.locator('#ticket-code-disclosure').get_attribute('open') is None:
            page.locator('#ticket-code-summary').click()
        page.locator('#ticket-code').fill(value)
        page.locator('#ticket-code-submit').click()
    random_id = stored(HISTORY)['active']['id']
    code('T:Z999')
    assert page.locator('#ticket-code-error').is_visible()
    assert stored(HISTORY)['active']['id'] == random_id
    code('I9-E8')
    fixed_id=stored(HISTORY)['active']['id']
    assert fixed_id != random_id
    assert page.locator('#tickets article').count() == 2
    assert page.locator('#tickets [data-ticket-solution][open]').count() == 0
    assert not page.locator('#tickets [data-ticket-next]').first.is_visible()
    page.locator('#tickets [data-ticket-solution] summary').first.click()
    page.locator('#tickets [data-ticket-next]').first.click()
    page.locator('#tickets [data-matan-note-card="36"]').click()
    assert 'ticket' not in parse_qs(urlparse(page.url).query)
    page.locator('[data-return-problem]').click()
    assert stored(HISTORY)['active']['id'] == fixed_id
    assert parse_qs(urlparse(page.url).query)['ticket']==['I9-E8']
    assert page.locator('#tickets [data-ticket-next]').first.inner_text() == 'Подсказка (1/5)'
    # Failure injection in this isolated browser: neither canonical card nor ticket may record half a grade.
    def fail(key):
        page.evaluate("key=>{window.originalSetItem ||= Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key||k.startsWith(key+':'))throw new DOMException('test quota','QuotaExceededError');return window.originalSetItem.call(this,k,v)}}",key)
    def restore(): page.evaluate('()=>{Storage.prototype.setItem=window.originalSetItem}')
    grade=page.locator('[data-ticket-grade="0:2"]')
    fail(HISTORY)
    page.locator('#newticket').click()
    assert stored(HISTORY)['active']['id'] == fixed_id
    assert page.locator('#tickets article').count() == 2
    grade.click()
    assert stored(HISTORY)['active']['results'] == {}
    assert not ((stored(PROGRESS) or {}).get('study',{}).get('attempts',{}))
    assert grade.is_enabled()
    restore()
    fail(PROGRESS)
    grade.click()
    assert stored(HISTORY)['active']['results'] == {}
    assert not ((stored(PROGRESS) or {}).get('study',{}).get('attempts',{}))
    restore()
    grade.click()
    assert stored(HISTORY)['active']['results']['p:I9']['grade'] == 2
    assert stored(PROGRESS)['p']['I9'] == 'ok'
    fail(HISTORY)
    page.locator('[data-ticket-undo="0"]').click()
    assert stored(HISTORY)['active']['results']['p:I9']['grade'] == 2
    assert stored(PROGRESS)['p']['I9'] == 'ok'
    restore()
    page.locator('[data-ticket-undo="0"]').click()
    assert stored(HISTORY)['active']['results'] == {}
    assert 'I9' not in stored(PROGRESS)['p']
    page.locator('[data-tab="review"]').click()
    assert 'ticket' not in parse_qs(urlparse(page.url).query)
    assert 'Повторить сейчас: 0' in page.locator('#reviewcard').inner_text()
    assert 'Новые (без интервальной попытки): 100' in page.locator('#reviewcard').inner_text()
    # Refresh a non-ticket tab must not unexpectedly return to the ticket.
    page.reload(wait_until='domcontentloaded')
    page.wait_for_function('()=>window.TrainerView?.ready',timeout=120000)
    assert page.locator('#review').is_visible()
    page.locator('[data-tab="ticket"]').click()
    assert stored(HISTORY)['active']['id'] == fixed_id
    page.locator('#close-ticket').click()
    assert page.locator('#ticket-empty').is_visible()
    page.locator('#ticket-history-summary').click()
    page.locator('[data-ticket-delete]').last.click()
    assert page.locator('#ticket-history-count').inner_text() == '(1)'
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+2')

def main():
    with tempfile.TemporaryDirectory(prefix='matan-audit-site-') as tmp:
        root=Path(tmp); session=root/'study-trainers'/'session'; session.mkdir(parents=True)
        rev=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
        archive=subprocess.check_output(['git','archive',rev],cwd=ROOT)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar: tar.extractall(session,filter='data')
        if core:=os.environ.get('MATAN_CORE_REF'):
            files=subprocess.check_output(['git','diff','--name-only',rev,core,'--','shared'],cwd=ROOT,text=True).splitlines()
            for path in files:
                (session/path).write_bytes(subprocess.check_output(['git','show',f'{core}:{path}'],cwd=ROOT))
        subprocess.run(['node','tools/build-live-trainers.cjs',str(session),rev],cwd=ROOT,check=True)
        server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=root))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                proxy=os.environ.get('HTTPS_PROXY')
                opts={'proxy':{'server':proxy,'bypass':'localhost,127.0.0.1'}} if proxy else {}
                browser=pw.chromium.launch(executable_path=CHROME,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--ignore-certificate-errors'],**opts)
                for width,height in [(1366,768),(393,852)]:
                    ctx=browser.new_context(viewport={'width':width,'height':height},ignore_https_errors=True)
                    page=ctx.new_page(); errors=[]
                    page.on('dialog',lambda d:d.accept());page.on('pageerror',lambda e: errors.append(str(e)))
                    page.goto(f'http://127.0.0.1:{server.server_port}/study-trainers/session/matan/',wait_until='domcontentloaded',timeout=120000)
                    run(page)
                    assert not errors,errors
                    print(f'MatAn {width}x{height}: proof, sources, search, disclosures, ticket URL, grade compensation, history PASS',flush=True)
                    ctx.close()
                browser.close()
        finally: server.shutdown()

if __name__=='__main__': main()
