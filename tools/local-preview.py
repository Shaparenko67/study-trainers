#!/usr/bin/env python3
"""Read-only local Study Trainers view from the current origin/main snapshot."""
import argparse, hashlib, html, io, json, mimetypes, os, posixpath, re, secrets, subprocess, tarfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qsl, urlencode, unquote, urlsplit, urlunsplit
from urllib.request import urlopen

PREFIX = "/study-trainers/session/"
PUBLIC = {"matan","diffeq","diffeq-theory","mots","electrical","scilab","java","glossary","archive","shared","account"}
ROOTS = {"index.html","privacy.html","terms.html","filippov-2007.pdf"}
PACKAGES = (
 ("https://registry.npmjs.org/katex/-/katex-0.16.9.tgz","a0ccc017a6bff9e9dbc014b324e5203c52df16aeff105d971e916ce65b552733","katex-0.16.9"),
 ("https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.120.0.tgz","6a117574ed33494a1e71e18b0955c62543689ac692c8b77a0f8a8bb2afb1ca50","supabase-2.120.0"),
)
PAGE_PANEL = '''<aside class="trainer-session" style="padding:6px 12px;border-bottom:1px solid var(--line);font:13px system-ui;color:inherit">Локальная учебная версия · <code>{revision}</code> · <a href="https://shafed.github.io/study-trainers/session/" target="_blank" rel="noopener">Онлайн-версия</a> · <a href="https://github.com/shafed/study-trainers/actions/workflows/trainer-pages.yml" target="_blank" rel="noopener">Публикация проверенной версии</a> · <a href="https://shafed.github.io/study-trainers/" target="_blank" rel="noopener">Стабильная версия</a> <span id="local-revision-status"></span></aside>'''
CLIENT = r'''<script>
(()=>{let busy=false; const current=document.querySelector('[data-local-revision]').dataset.localRevision;
const el=document.querySelector('#local-revision-status');
async function check(reload=false){if(busy||document.hidden)return;busy=true;try{
 const r=await fetch('/__study_revision',{cache:'no-store'});const x=await r.json();
 if(x.revision!==current){if(reload===true){location.reload();return;}el.textContent=' · Есть новая версия: ';const a=document.createElement('a');a.textContent='Обновить';a.href=location.href;el.append(a);}
 else if(!x.online){el.textContent=' · Нет связи, последняя копия';}
 else el.textContent='';
}catch{el.textContent=' · Нет связи с сервером';}finally{busy=false;}}
window.addEventListener('focus',()=>check(true));document.addEventListener('visibilitychange',()=>check(true));
setInterval(check,20000);check();
})();
</script>'''
def vendors():
    cache=Path(os.environ.get("XDG_CACHE_HOME",str(Path.home()/".cache")))/"study-trainers-local"/"vendor"
    cache.mkdir(parents=True,exist_ok=True)
    result={}
    for url, digest, name in PACKAGES:
        saved=cache/(name+".tgz")
        data=saved.read_bytes() if saved.is_file() else b""
        if hashlib.sha256(data).hexdigest()!=digest:
            with urlopen(url,timeout=35) as response:
                data=response.read(12*1024*1024)
            if hashlib.sha256(data).hexdigest()!=digest: raise RuntimeError("Dependency checksum mismatch: "+name)
            temp=saved.with_suffix(".tmp")
            temp.write_bytes(data)
            temp.replace(saved)
        with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as archive:
            for member in archive.getmembers():
                if not member.isfile(): continue
                path=member.name
                if name.startswith("katex"):
                    if not (path in ("package/dist/katex.min.css","package/dist/katex.min.js","package/dist/contrib/auto-render.min.js") or path.startswith("package/dist/fonts/")): continue
                    dest=path.removeprefix("package/dist/")
                else:
                    if path!="package/dist/umd/supabase.js": continue
                    dest="supabase.js"
                if ".." in PurePosixPath(dest).parts: continue
                result["shared/vendor/"+name+"/"+dest]=archive.extractfile(member).read()
    assert "shared/vendor/katex-0.16.9/fonts/KaTeX_Main-Regular.woff2" in result
    assert "shared/vendor/supabase-2.120.0/supabase.js" in result
    return result

def public_asset(path):
    return bool(path.split("/")[0] in PUBLIC and not path.startswith(("shared/vendor/","archive/files/")) and re.fullmatch(r"(?:[\w.-]+/)+[\w.-]+\.(?:js|css)",path))

class Snapshot:
    def __init__(self,repo):
        self.repo=repo
        self.lock=threading.Lock()
        self.last=0
        self.online=False
        self.revision=self.git("rev-parse","refs/remotes/origin/main").decode().strip()
        self.files=set()
        self.pinned={self.revision}
        self.refresh_tree()
    def git(self,*args,timeout=8):
        return subprocess.check_output(["git","-C",str(self.repo),*args],stderr=subprocess.DEVNULL,timeout=timeout,env={**os.environ,"GIT_TERMINAL_PROMPT":"0"})
    def refresh_tree(self):
        names=self.git("ls-tree","-r","-z","--name-only",self.revision)
        self.files=set(names.decode().split("\0"))
    def refresh(self):
        with self.lock:
            if time.monotonic()-self.last<3: return
            try:
                # The public fetch never writes user worktree, index, local branch, or stable.
                self.git("fetch","--quiet","--no-tags","https://github.com/shafed/study-trainers.git","+refs/heads/main:refs/remotes/origin/main",timeout=10)
                sha=self.git("rev-parse","refs/remotes/origin/main").decode().strip()
                if sha!=self.revision:
                    self.revision=sha
                    self.pinned.add(sha)
                    self.refresh_tree()
                self.online=True
            except (OSError,subprocess.SubprocessError):
                self.online=False
            finally:self.last=time.monotonic()
    def content(self,path,revision=None):
        with self.lock:
            rev=revision or self.revision
            if rev!=self.revision:
                # A page may finish loading after a parallel tab has refreshed origin/main.
                # Serve the exact historical public asset, never a private or unrelated revision.
                if not re.fullmatch(r"[a-f0-9]{40}",rev) or not public_asset(path):return None,self.revision
                if rev not in self.pinned:
                    try:self.git("merge-base","--is-ancestor",rev,self.revision)
                    except (OSError,subprocess.SubprocessError):return None,self.revision
                    self.pinned.add(rev)
            if rev==self.revision and path not in self.files:return None,rev
            try:return self.git("show",rev+":"+path,timeout=12),rev
            except subprocess.CalledProcessError:return None,rev
    def state(self):
        with self.lock:return {"revision":self.revision,"online":self.online}

def safe_path(request):
    path=unquote(urlsplit(request).path)
    if not path.startswith(PREFIX):return None
    tail=path[len(PREFIX):]
    if "\\" in tail or "\0" in tail or any(x in (".","..") or x.startswith(".") for x in tail.split("/") if x):return None
    if not tail or tail.endswith("/"):tail+="index.html"
    parts=tail.split("/")
    if len(parts)==1 and tail in ROOTS:return tail
    if len(parts)>1 and parts[0] in PUBLIC and all(parts):return tail
    return None

def pin_shared_assets(source,path,revision):
    """Pin source assets to the same Git snapshot as the HTML, even with no-store."""
    tags=re.compile(r"<script\b[^>]*>[\s\S]*?</script\s*>|<link\b[^>]*>",re.I)
    attr=re.compile(r"""(\b(?:src|href)\s*=\s*)(["'])(.*?)\2""",re.I)
    def rewrite_tag(match):
        tag=match[0]
        if tag.lower().startswith("<script"):opening=tag.split(">",1)[0]+">"
        else:opening=tag
        voice=False
        def rewrite_attr(m):
            nonlocal voice
            prefix,quote,value=m.groups()
            parsed=urlsplit(html.unescape(value))
            if parsed.scheme or parsed.netloc or not parsed.path or parsed.path.startswith("/"):return m[0]
            target=posixpath.normpath(posixpath.join(posixpath.dirname(path),unquote(parsed.path)))
            if not public_asset(target):return m[0]
            voice=target=="shared/voice.js"
            params=[(k,v) for k,v in parse_qsl(parsed.query,keep_blank_values=True) if k!="rev"]
            params.append(("rev",revision))
            new=urlunsplit(("", "", parsed.path, urlencode(params), parsed.fragment))
            return prefix+quote+html.escape(new,quote=True)+quote
        pinned=attr.sub(rewrite_attr,opening,count=1)
        if voice:pinned=pinned[:-1]+' data-worker-src="voice-worker.js?rev='+revision+'">'
        return pinned+tag[len(opening):]
    return tags.sub(rewrite_tag,source)

def secure_trainer(source):
    nonce=secrets.token_urlsafe(18)
    policy="script-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com 'nonce-"+nonce+"'; script-src-attr 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
    source=source.replace('media="print" onload="this.media=\"all\""','media="all"')
    source=source.replace("media=\"print\" onload=\"this.media='all'\"","media=\"all\"")
    # Add a nonce only to actual script opening tags, not snippets inside a script literal.
    def nonce_script(match):
        full=match[0];opening=full.split(">",1)[0]+">"
        if re.search(r"\bsrc\s*=",opening,re.I):return full
        return opening.replace("<script",'<script nonce="'+nonce+'"',1)+full[len(opening):]
    source=re.sub(r"<script\b[^>]*>[\s\S]*?</script\s*>",nonce_script,source,flags=re.I)
    return re.sub(r"<head\b[^>]*>",lambda m:m[0]+'<meta http-equiv="Content-Security-Policy" content="'+policy+'">',source,count=1)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args): pass
    def do_HEAD(self): self.respond(False)
    def do_GET(self): self.respond(True)
    def send(self,data,kind,body,revision=None):
        self.send_response(200)
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","same-origin")
        if revision:self.send_header("X-Study-Revision",revision)
        self.end_headers()
        if body:self.wfile.write(data)
    def respond(self,body):
        if self.headers.get("Host") not in {f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}:return self.send_error(403)
        if urlsplit(self.path).path=="/":
            self.send_response(302);self.send_header("Location",PREFIX);self.end_headers();return
        if urlsplit(self.path).path=="/__study_revision":
            self.server.snapshot.refresh()
            return self.send(json.dumps(self.server.snapshot.state()).encode(),"application/json",body)
        path=safe_path(self.path)
        if path is None:return self.send_error(404)
        if path=="shared/editor.html":
            # The web editor broker only trusts the published Pages origin.
            # Keep its existing authentication and CORS policy unchanged.
            query=urlsplit(self.path).query
            subject=re.fullmatch(r"subject=(matan|diffeq|mots|electrical|java|scilab|glossary)",query)
            target="https://shafed.github.io/study-trainers/session/shared/editor.html?subject="+(subject[1] if subject else "matan")
            self.send_response(302);self.send_header("Location",target);self.end_headers();return
        if path.endswith(".html"):self.server.snapshot.refresh()
        try:
            if path.startswith("shared/vendor/"):
                data=self.server.vendor.get(path);rev=self.server.snapshot.state()["revision"]
            else:
                supplied=dict(parse_qsl(urlsplit(self.path).query)).get("rev")
                if supplied and not public_asset(path):supplied=None
                data,rev=self.server.snapshot.content(path,supplied)
            if data is None:return self.send_error(404)
            if path.endswith(".html") and path!="shared/editor.html":
                source=data.decode("utf-8")
                panel=PAGE_PANEL.format(revision=rev[:7])
                if path in ("index.html","account/index.html"):
                    panel=panel.replace(' <span id="local-revision-status">',' · <a href="study-cards://all/pick/0">Редактор карточек</a> <span id="local-revision-status">')
                marker='<span hidden data-local-revision="'+html.escape(rev)+'"></span>'
                source=re.sub(r"(<body\b[^>]*>)",lambda m:m[1]+marker+panel,source,count=1,flags=re.I)
                source=re.sub(r"</body>",lambda m:CLIENT+m[0],source,count=1,flags=re.I)
                source=pin_shared_assets(source,path,rev)
                if path.split("/")[0] in {"matan","diffeq","mots","electrical","scilab","java","glossary"}:
                    source=secure_trainer(source)
                data=source.encode()
            kind=mimetypes.guess_type(path)[0] or "application/octet-stream"
            if kind.startswith("text/") or kind in ("application/javascript","application/json"):kind+="; charset=utf-8"
            self.send(data,kind,body,rev)
        except (BrokenPipeError,ConnectionResetError):pass
        except (OSError,subprocess.SubprocessError):self.send_error(503,"Local snapshot unavailable")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo",type=Path,default=Path(__file__).resolve().parents[1],help="Study Trainers checkout (default: repository containing this script)")
    parser.add_argument("--port",type=int,default=8790)
    args=parser.parse_args()
    snapshot=Snapshot(args.repo)
    snapshot.refresh()
    # Authorized only on loopback; never serves files outside the published Git trees.
    server=ThreadingHTTPServer(("127.0.0.1",args.port),Handler)
    server.snapshot=snapshot
    server.vendor=vendors()
    print(f"Serving {snapshot.revision[:7]} at http://127.0.0.1:{args.port}{PREFIX}",flush=True)
    server.serve_forever()

if __name__=="__main__":main()
