#!/usr/bin/env python3
"""Edit trainer cards in your own text editor and save them to main on GitHub.

  cards.py list SUBJECT          cards of a trainer: key, tab, title
  cards.py open SUBJECT KEY      write the card to a text file and print its path
  cards.py save FILE             check the file and commit the changed parts
  cards.py preview               serve a live preview of the card on this computer
  cards.py install [TERMINAL] [PORT]    install the Linux browser button and optionally choose a preview port

GitHub access comes from GH_TOKEN, GITHUB_TOKEN or `gh auth login`.
The parsing below is the Python twin of shared/cards.js: change both together.
"""
import base64
import http.server
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.dont_write_bytecode = True  # Keep the local checkout clean during editor launches.
from cards_desktop import (DesktopError, kitty_session, nvim_in_session, nvim_kitty_window,
                           kitty_launch_nvim, kitty_focus_window, launch_preview)

ROOT = Path(__file__).resolve().parent.parent
REPO = os.environ.get("STUDY_CARDS_REPO", "shafed/study-trainers")
BRANCH = os.environ.get("STUDY_CARDS_BRANCH", "main")
API = "https://api.github.com"
CACHE = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "study-cards"
DEFAULT_PORT = 8765
PORT = DEFAULT_PORT
IDLE = 600  # seconds without a request

BANKS = {
    "matan": "T P PROOF_IDEAS ANSWER_CHECKLIST", "diffeq": "P S X", "mots": "rows optimizationMethods",
    "java": "Q JAVA_BASICS QUIZ COURSE_QUIZ", "electrical": "BANK REF", "scilab": "TH TK CHEAT CODE",
    "glossary": "ITEMS",
}
NAMES = {
    "refs": "Источник", "extra": "Дополнение", "deps": "Что нужно знать", "t": "Название", "s": "Формулировка",
    "p": "Доказательство", "q": "Задание", "cond": "Условие", "steps": "Решение", "title": "Название",
    "source": "Источник", "short": "Кратко", "prompt": "Вопрос", "options": "Ответы", "body": "Пояснение",
    "notes": "Сноски", "plan": "План", "a": "Ответ", "desc": "Описание", "hint": "Подсказка", "answer": "Ответ",
    "proof": "Доказательство", "label": "Текст", "ref": "Определение", "ru": "Перевод",
}
SKIP = {"id", "n", "g", "group", "tr", "type", "img", "image", "url", "key", "kind"}
TAG = re.compile(r"</?[A-Za-z][A-Za-z0-9_-]*(?:\s+[^<>]*?)?/?>")
DOLLAR = re.compile(r"(?<!\\)\$")
NOTE = re.compile(r"⟦[0-9]+⟧")
INSERT = re.compile(r"(\$\{(?:[^{}]|\{[^{}]*\})*\})")
TITLE = re.compile(r"(Название|Вопрос|Условие|Задание|Кратко|Формулировка|1)")


class CardError(Exception):
    pass


# Footnote positions count UTF-16 units, as JavaScript does.
def to_units(text):
    raw = text.encode("utf-16-le", "surrogatepass")
    return "".join(chr(raw[i] | raw[i + 1] << 8) for i in range(0, len(raw), 2)) if any(ord(c) > 0xFFFF for c in text) else text


def from_units(text):
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le")


class Field:
    def __init__(self, label, start, end, value, encode):
        self.label, self.start, self.end, self.value, self.encode = label, start, end, value, encode
        self.markers, self.attr = [], None


class Card:
    def __init__(self, key):
        self.key, self.fields = key, []

    @property
    def title(self):
        return next((f.value for f in self.fields if TITLE.fullmatch(f.label) and f.value), self.fields[0].value)


def encode_json(value):
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c")


def template_encoder(raw, value):
    parts, head = INSERT.split(value), raw[:raw.index("`") + 1]

    def encode(new):
        now = INSERT.split(new)
        if len(now) != len(parts) or any(
            s != parts[i] if i % 2 else re.search(r"`|\$\{|\\\Z|</script", s, re.I) for i, s in enumerate(now)
        ):
            raise CardError("Сохраните вставки шаблона и обратные кавычки без изменений.")
        return head + new + "`"

    return encode


class Reader:
    """Reads one literal data bank. Never executes a trainer."""

    def __init__(self, source, bank, pos, on_item):
        self.s, self.bank, self.pos, self.on_item = source, bank, pos, on_item

    def fail(self, what):
        raise CardError(f"Не удалось прочитать раздел {self.bank} ({what}, {self.pos}). Запись остановлена.")

    def skip(self):
        s = self.s
        while self.pos < len(s):
            if s[self.pos].isspace():
                self.pos += 1
            elif s.startswith("//", self.pos):
                self.pos = s.find("\n", self.pos) + 1 or len(s)
            elif s.startswith("/*", self.pos):
                stop = s.find("*/", self.pos + 2)
                if stop < 0:
                    self.fail("comment")
                self.pos = stop + 2
            else:
                break

    def at(self):
        return self.s[self.pos] if self.pos < len(self.s) else ""

    def read(self, path, fields):
        s = self.s
        self.skip()
        ch = self.at()
        if ch and ch in "[{":
            close = "}" if ch == "{" else "]"
            self.pos += 1
            self.skip()
            index = 0
            while self.pos < len(s) and self.at() != close:
                prop, index = index, index + 1
                if ch == "{":
                    m = re.compile(r"""(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_$]+))\s*:""").match(s, self.pos)
                    if not m:
                        self.fail("key")
                    prop, self.pos = m[1] or m[2] or m[3], m.end()
                inner = fields if path else []
                self.read(path + [prop], inner)
                if not path:
                    self.on_item(prop, inner)
                self.skip()
                if self.at() == ",":
                    self.pos += 1
                    self.skip()
                elif self.at() != close:
                    self.fail("separator")
            self.pos += 1
            return
        start = self.pos
        if s.startswith("R`", self.pos):
            self.pos += 1
            ch = "`"
        if ch and ch in "\"'`":
            self.pos += 1
            depth = 0
            while self.pos < len(s):
                c = s[self.pos]
                if c == "\\":
                    self.pos += 2
                    continue
                if ch == "`" and s.startswith("${", self.pos):
                    depth += 1
                    self.pos += 2
                    continue
                if depth and c == "}":
                    depth -= 1
                if not depth and self.at() == ch:
                    break
                self.pos += 1
            if self.pos >= len(s):
                self.fail("string")
            self.pos += 1
            raw, encode = s[start:self.pos], encode_json
            try:
                if ch == '"':
                    value = json.loads(raw)
                elif ch == "'":
                    value = json.loads('"' + raw[1:-1].replace("\\'", "'").replace('"', '\\"') + '"')
                else:
                    value = raw[raw.index("`") + 1:-1]
                    encode = template_encoder(raw, value)
            except ValueError:
                self.fail("string")
            fields.append({"path": path[1:], "value": value, "start": start, "end": self.pos, "encode": encode})
            return
        atom = re.compile(r"[^,\]}]+").match(s, self.pos)
        if not atom:
            self.fail("value")
        self.pos = atom.end()
        fields.append({"path": path[1:], "value": atom[0].strip(), "start": start, "end": self.pos, "encode": None})


DU_THEORY_OPEN = "const DU_THEORY_HTML=String.raw`"
DU_THEORY_CLOSE = "`;\n// End DU theory HTML."


def diffeq_theory_block(source):
    declarations = list(re.finditer(r"^[ \t]*const\s+DU_THEORY_HTML\s*=", source, re.M))
    if not declarations:
        return None
    decl_start = declarations[0].start()
    start = decl_start + len(DU_THEORY_OPEN)
    end = source.find(DU_THEORY_CLOSE, start)
    html = source[start:end]
    if (len(declarations) != 1 or not source.startswith(DU_THEORY_OPEN, decl_start) or end < start
            or not html.startswith('<article class="q"') or not html.endswith("</article>")
            or re.search(r"`|\$\{|\r|</script\b", html, re.I)):
        raise CardError("Некорректный шаблон теории ДУ.")
    return start, html


def du_theory_text(value):
    if re.search(r"`|\$\{|\r|</script\b", value, re.I):
        raise CardError("Не изменяйте границы шаблона теории.")
    return value


def scan(source, subject):
    cards = {}

    def add(key, label, start, end, value, encode):
        field = Field(label, start, end, value, encode)
        cards.setdefault(key, Card(key)).fields.append(field)
        return field

    def take(bank, prop, items):
        ident = next((f["value"] for f in items if len(f["path"]) == 1 and f["path"][0] in ("id", "n")), None)
        if bank == "rows":
            ident = items[0]["value"]
        if bank == "T":
            key = f"№{ident}"
        elif bank in ("PROOF_IDEAS", "ANSWER_CHECKLIST"):
            key = f"№{prop}"
        elif bank == "optimizationMethods":
            key = f"Метод {prop}"
        elif bank == "CODE":
            key = prop
        elif ident and bank not in ("QUIZ", "COURSE_QUIZ"):
            key = ident
        else:
            key = f"{bank} {ident or int(prop) + 1}"
        for item in items:
            path = item["path"]
            first = path[0] if path else None
            if not item["encode"] or first in SKIP or bank == "rows" and first == 0:
                continue
            if bank == "T" and ident == "1" and first == "s":
                continue
            if bank in ("PROOF_IDEAS", "ANSWER_CHECKLIST") and key not in cards:
                continue
            words = [{"PROOF_IDEAS": "Идея доказательства", "ANSWER_CHECKLIST": "Самопроверка", "CODE": "Код"}.get(bank)]
            for i, x in enumerate(path):
                if i == 0 and bank == "rows":
                    row = ["", "", "Условие" if key.startswith("З") else "Вопрос", "Подсказка", "Ответ", "Название", "Учебник", "Тема"]
                    words.append(x < len(row) and row[x] or f"Часть {x}")
                else:
                    words.append(NAMES.get(x) or (str(x + 1) if isinstance(x, int) else x))
            field = add(key, " · ".join(filter(None, words)), item["start"], item["end"], item["value"], item["encode"])
            if bank == "T" and first == "p":
                notes = [t for t in items if t["path"][0] == "notes" and len(t["path"]) > 2
                         and t["path"][2] in ("at", "alsoAt") and re.fullmatch("[0-9]+", t["value"])]
                field.markers = sorted(({**t, "marker": f"⟦{t['path'][1] + 1}⟧"} for t in notes), key=lambda t: -int(t["value"]))
                for m in field.markers:
                    at = int(m["value"])
                    field.value = field.value[:at] + m["marker"] + field.value[at:]

    for bank in BANKS[subject].split():
        found = re.search(r"(?:\bconst\s+|,)\s*" + bank + r"\s*=\s*(?=[\[{])", source)
        if found:
            Reader(source, bank, found.end(), lambda prop, items, bank=bank: take(bank, prop, items)).read([], [])

    if subject == "matan":
        marker = "t.n===1?"
        i = source.find(marker + '"') + len(marker)
        m = re.compile(r'"(?:\\.|[^"\\])*"', re.S).match(source, i)
        if m:
            add("№1", "Формулировка · HTML", i, m.end(), json.loads(m[0]), encode_json)

    if subject == "diffeq":
        block = diffeq_theory_block(source)
        offset, theory = block if block is not None else (0, source)
        same = du_theory_text if block is not None else lambda v: v
        for m in re.finditer(r'<article class="q"[^>]*\bid="q(k?)([0-9]+)"[^>]*>[\s\S]*?</article>', theory):
            key, html, base = ("К" if m[1] else "СДО ") + m[2], m[0], offset + m.start()
            title = re.search(r"<h4[^>]*>([\s\S]*?)</h4>", html)
            if title:
                field = add(key, "Название", base + title.start(1), base + title.end(1), title[1], same)
                attr = re.search(r' data-name="([^"]*)"', html.split(">")[0])
                if attr:
                    field.attr = (base + attr.start(1), base + attr.end(1))
            segments = list(re.finditer(r'<div class="(f|proof-idea|pf|proof-note-bank)"[^>]*>', html))
            labels = {"f": "Формулировка", "proof-idea": "Идея доказательства", "pf": "Доказательство", "proof-note-bank": "Сноски"}

            def block(label, a, b):
                if b > a:
                    add(key, label + " · HTML", base + a, base + b, html[a:b], same)

            if not segments:
                block("Ответ", html.find("</summary>") + 10, html.find("</details>"))
            for seg in segments:
                depth = 1
                for tag in re.compile(r"</?div\b[^>]*>").finditer(html, seg.end()):
                    depth += -1 if tag[0][1] == "/" else 1
                    if not depth:
                        block(labels[seg[1]], seg.end(), tag.start())
                        break
    return list(cards.values())


def short(value):
    """Tags without attributes: that is what people edit. full() puts the attributes back."""
    return TAG.sub(lambda m: re.sub(r"\s[\s\S]*?(/?>)\Z", r"\1", m[0]), value)


def full(field, text):
    was = iter(TAG.findall(field.value))

    def back(m):
        old = next(was, None)
        return old if old is not None and short(old) == m[0] else m[0]

    return TAG.sub(back, text)


def problem(field, value):
    if not value.strip() and field.value.strip():
        return "Поле пустое."
    if re.search(r"</?script\b", value, re.I):
        return "Тег script здесь запрещён."
    was, now = TAG.findall(field.value), TAG.findall(value)
    for i in range(max(len(was), len(now))):
        a, b = was[i] if i < len(was) else None, now[i] if i < len(now) else None
        if a != b:
            if a and len(now) <= len(was):
                return f"Верните служебный тег {short(a)} на место."
            return f"Уберите лишний тег {short(b)}."
    if len(DOLLAR.findall(value)) % 2 != len(DOLLAR.findall(field.value)) % 2:
        return "Не хватает знака $: у каждой формулы он стоит в начале и в конце."
    names = [m["marker"] for m in field.markers]
    for name in names:
        need, have = names.count(name), value.count(name)
        if have != need:
            return ("Верните метку сноски " if have < need else "Уберите лишнюю метку сноски ") + name + "."
    return ""


def patch(source, subject, cards, edits):
    """edits: {field: new value}. Returns the new source or raises; nothing else in the file changes."""
    replacements = []
    for field, value in edits.items():
        wrong = problem(field, value)
        if wrong:
            raise CardError(f"«{field.label}». {wrong}")
        if field.attr:
            replacements.append((*field.attr, re.sub(r"<[^>]*>", "", value).replace('"', "&quot;")))
        clean = value
        if field.markers:
            markers, out, last = list(reversed(field.markers)), "", 0
            for m in NOTE.finditer(value):
                mark = next((x for x in markers if x["marker"] == m[0]), None)
                if not mark:
                    raise CardError("Лишняя метка сноски " + m[0])
                markers.remove(mark)
                out += value[last:m.start()]
                last = m.end()
                replacements.append((mark["start"], mark["end"], str(len(out))))
            clean = out + value[last:]
        replacements.append((field.start, field.end, field.encode(clean)))
    result, limit = source, len(source)
    for start, end, text in sorted(replacements, key=lambda r: -r[0]):
        if end > limit:
            raise CardError("Пересечение полей. Сохраните изменения отдельно.")
        result, limit = result[:start] + text + result[end:], start
    want = [(c.key, [edits.get(f, f.value) for f in c.fields]) for c in cards]
    if [(c.key, [f.value for f in c.fields]) for c in scan(result, subject)] != want:
        raise CardError("Структура карточек изменилась. Запись отменена.")
    return result


# --- the text file ---------------------------------------------------------------------------

PART = re.compile(r"^<!-- часть ([0-9]+): .*-->[ \t]*$", re.M)


def to_text(subject, card):
    plain = " ".join(re.sub(r"<[^>]*>", "", short(card.title)).split()).replace("--", "—")[:90]
    out = [f"<!-- {subject} · {card.key} · {plain} -->",
           "<!-- Меняйте текст под строками «часть». Сами эти строки и теги <...> оставьте как есть. -->"]
    for i, f in enumerate(card.fields, 1):
        out += ["", f"<!-- часть {i}: {f.label.replace(' · HTML', '')} -->", short(f.value).strip()]
    return "\n".join(out) + "\n"


def from_text(text):
    found = list(PART.finditer(text))
    parts = {int(m[1]): text[m.end():n.start() if n else len(text)].strip()
             for m, n in zip(found, found[1:] + [None])}
    if len(parts) != len(found):
        raise CardError("Одна из строк «часть» повторяется.")
    return parts


def changed(card, parts):
    """The fields whose text differs from the card."""
    if set(parts) != set(range(1, len(card.fields) + 1)):
        raise CardError("Верните строки «<!-- часть … -->»: по ним видно, где какая часть карточки.")
    edits = {}
    for i, f in enumerate(card.fields, 1):
        old = short(f.value)
        if parts[i] != old.strip():
            lead, tail = old[:len(old) - len(old.lstrip())], old[len(old.rstrip()):]
            edits[f] = full(f, lead + parts[i] + tail)
    return edits


# --- GitHub ----------------------------------------------------------------------------------

def token():
    value = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if not value:
        try:
            value = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True).stdout.strip()
        except OSError:
            pass
    if not value:
        raise CardError("Нет доступа к GitHub. Выполните gh auth login.")
    return value


class Conflict(CardError):
    pass


def card_source_path(subject, index):
    """Match the web/broker's fixed per-subject source contract."""
    if subject not in BANKS:
        raise CardError("Неверный тренажёр.")
    head = re.search(r"<head\b[^>]*>([\s\S]*?)</head\s*>", index, re.I)
    markup = re.sub(r"<(script|style)\b[^>]*>[\s\S]*?</\1\s*>|<!--[\s\S]*?-->", "", head[1] if head else "", flags=re.I)
    markers = []
    for tag in re.finditer(r"<meta\b[^>]*>", markup, re.I):
        attrs = {m[1].lower(): m[2] if m[2] is not None else m[3]
                 for m in re.finditer(r"""\b([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""", tag[0])}
        if attrs.get("name") == "trainer-card-source":
            markers.append(attrs.get("content"))
    if not markers:
        return f"{subject}/index.html"
    if markers != ["bank.js"]:
        raise CardError("Некорректный источник карточек.")
    return f"{subject}/bank.js"


def github_request(url, body=None, method=None):
    headers={"Authorization": "Bearer " + token(), "Accept": "application/vnd.github+json", "User-Agent": "study-cards"}
    if body is not None: headers["Content-Type"]="application/json"
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 method=method or ("PUT" if body is not None else "GET"),headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as e:
        if e.code in (409, 422):
            raise Conflict("Файл на GitHub изменился во время записи. Сохраните ещё раз.")
        raise CardError({401: "GitHub не принял ключ доступа. Выполните gh auth login.",
                         403: "Нет права записи в репозиторий.",
                         404: "Файл не найден или нет права записи в репозиторий."}.get(e.code, f"GitHub ответил {e.code}."))
    except OSError as e:
        raise CardError(f"Нет связи с GitHub: {getattr(e, 'reason', e)}")


def request(subject, body=None, *, source_path=None, ref=None):
    if subject not in BANKS:
        raise CardError("Неверный тренажёр.")
    source_path = source_path or f"{subject}/index.html"
    if source_path not in (f"{subject}/index.html", f"{subject}/bank.js"):
        raise CardError("Неверный источник карточек.")
    url = f"{API}/repos/{REPO}/contents/{source_path}"
    return github_request(url if body else f"{url}?ref={urllib.parse.quote(ref or BRANCH, safe='')}", body)


def branch_revision():
    answer = github_request(f"{API}/repos/{REPO}/commits/{urllib.parse.quote(BRANCH, safe='')}")
    sha=answer.get("sha", "")
    if not re.fullmatch(r"[a-fA-F0-9]{40}", sha):
        raise CardError("Не удалось определить ревизию карточек.")
    return sha


def read_source(subject, path, ref=None):
    data = request(subject, source_path=path, ref=ref)
    if data.get("type") != "file" or data.get("path") != path or data.get("encoding") != "base64" or not re.fullmatch(r"[a-fA-F0-9]{40}", data.get("sha", "")):
        raise CardError("Не удалось получить файл карточек.")
    return base64.b64decode(data["content"]).decode("utf-8"), data["sha"]


def fetch_snapshot(subject):
    if subject not in BANKS:
        raise CardError("Тренажёры: " + ", ".join(BANKS))
    index_path = f"{subject}/index.html"
    source, sha = read_source(subject, index_path)
    path = card_source_path(subject, source)
    ref = None
    if path != index_path:
        # Read both the layout selector and bank from one immutable commit.
        ref=branch_revision()
        source, sha=read_source(subject,index_path,ref)
        path=card_source_path(subject,source)
        if path != index_path:
            source, sha=read_source(subject,path,ref)
    source=to_units(source)
    return source, sha, scan(source, subject), path, ref


def fetch(subject):
    return fetch_snapshot(subject)[:3]


def commit_bank(subject, source_path, revision, content, message):
    # Atomic exact expectedHeadOid protects the activation marker as well as bank bytes.
    if source_path != f"{subject}/bank.js" or not re.fullmatch(r"[a-fA-F0-9]{40}", revision or ""):
        raise Conflict("Неверная ревизия источника карточек.")
    request_body={
        "query": "mutation CommitBank($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }",
        "variables":{"input":{"branch":{"repositoryNameWithOwner":REPO,"branchName":BRANCH.removeprefix("refs/heads/")},
                              "expectedHeadOid":revision,"message":{"headline":message},
                              "fileChanges":{"additions":[{"path":source_path,"contents":base64.b64encode(content.encode("utf-8")).decode()}]}}}}
    result=github_request(API+"/graphql",request_body,method="POST")
    errors=result.get("errors",[])
    if errors:
        if any(e.get("type")=="STALE_DATA" or re.search(r"expected.*(?:head|oid|branch|point)|(?:head|branch).*changed|stale",str(e.get("message","")),re.I) for e in errors):
            raise Conflict("Ветка изменилась во время записи. Сохраните ещё раз.")
        raise CardError("GitHub отклонил запись источника карточек.")
    commit=(((result.get("data") or {}).get("createCommitOnBranch") or {}).get("commit") or {}).get("oid","")
    if not re.fullmatch(r"[a-fA-F0-9]{40}",commit):
        raise CardError("GitHub не подтвердил запись.")
    return commit


def find(cards, key):
    card = next((c for c in cards if c.key.casefold() == key.casefold()), None)
    if not card:
        raise CardError(f"Карточка {key} не найдена.")
    return card


def base_path(path):
    return path.with_suffix(".base.json")


def write_base(path, subject, card, source_path=None):
    base_path(path).write_text(json.dumps(
        {"subject": subject, "key": card.key, "sourcePath": source_path or f"{subject}/index.html", "labels": [f.label for f in card.fields], "values": [f.value for f in card.fields], "text": to_text(subject, card)},
        ensure_ascii=True), encoding="utf-8")


def read_base(path):
    try:
        base = json.loads(base_path(path).read_text(encoding="utf-8"))
        return {**base, "values": [to_units(v) for v in base["values"]], "text": to_units(base["text"])}
    except OSError:
        raise CardError("Откройте карточку командой :Cards или cards.py open.")


def open_card(subject, key):
    _, _, cards, source_path, _ = fetch_snapshot(subject)
    card = find(cards, key)
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / (subject + "-" + re.sub(r"[^\w-]+", "_", card.key) + ".card")
    if path.exists() and base_path(path).exists():
        try:
            unsaved = from_text(to_units(path.read_text(encoding="utf-8"))) != from_text(read_base(path)["text"])
        except CardError:
            unsaved = True
        if unsaved:
            print("Здесь остались правки, которых нет на GitHub. Чтобы начать заново, удалите этот файл.", file=sys.stderr)
            return path
    write_base(path, subject, card, source_path)
    text = from_units(to_text(subject, card))
    if not path.exists() or path.read_text(encoding="utf-8") != text:
        path.write_text(text, encoding="utf-8", newline="\n")
    return path


def save(path):
    path = Path(path).resolve()
    base = read_base(path)
    subject, key = base["subject"], base["key"]
    text = from_text(to_units(path.read_text(encoding="utf-8")))
    before = from_text(base["text"])
    if text == before:
        return "Изменений нет."
    for attempt in range(2):
        source, sha, cards, source_path, revision = fetch_snapshot(subject)
        card, parts = find(cards, key), dict(text)
        labels = [field.label for field in card.fields]
        if ("labels" in base and base["labels"] != labels) or ("labels" not in base and source_path != base.get("sourcePath", f"{subject}/index.html")):
            raise CardError("Источник или порядок полей изменился. Скопируйте свои правки и откройте карточку заново.")
        if len(card.fields) != len(base["values"]) or set(parts) != set(before):
            changed(card, parts)
            raise CardError("Карточка на GitHub стала другой. Скопируйте свои правки, удалите файл и откройте карточку снова.")
        # Parts that were not touched here follow GitHub; a part changed on both sides is never overwritten.
        now = {i: short(f.value).strip() for i, f in enumerate(card.fields, 1)}
        for i, f in enumerate(card.fields, 1):
            if parts[i] == before[i]:
                parts[i] = now[i]
            elif f.value != base["values"][i - 1] and parts[i] != now[i]:
                raise CardError(f"«{f.label}» тем временем изменили на GitHub. Скопируйте свой текст, удалите файл и откройте карточку снова.")
        edits = changed(card, parts)
        if not edits:
            commit = None
            break
        result = from_units(patch(source, subject, cards, edits))
        try:
            message=f"[editor] {subject}: {key}"
            if source_path.endswith("/bank.js"):
                commit=commit_bank(subject,source_path,revision,result,message)
            else:
                commit = request(subject, {"message": message, "branch": BRANCH, "sha": sha,
                                           "content": base64.b64encode(result.encode("utf-8")).decode()},
                                 source_path=source_path)["commit"]["sha"]
            break
        except Conflict:
            if attempt:
                raise
    # An untouched part keeps its old base: the file still shows the old text, and the next save must not send it.
    for i, f in enumerate(card.fields, 1):
        f.value = base["values"][i - 1] if text[i] == before[i] else edits.get(f, f.value)
    write_base(path, subject, card, source_path)
    return f"Сохранено в {BRANCH} · {commit[:7]}" if commit else "На GitHub уже такой текст."


# --- preview ---------------------------------------------------------------------------------

def shown():
    """What Neovim shows: a line about the cursor, the text, and where each part of it starts."""
    head, text = (CACHE / "preview.txt").read_text(encoding="utf-8").split("\n", 1)
    text, places = to_units(text), []
    found = list(PART.finditer(text))
    for m, n in zip(found, found[1:] + [None]):
        body = text[m.end():n.start() if n else len(text)]
        places.append((m.end() + len(body) - len(body.lstrip()), m.start()))
    return json.loads(head), text, places


def cursor(head, text, places):
    """The part under the cursor and the offset in it, counted as in the page."""
    lines = text.split("\n")
    line = max(0, min(head["line"], len(lines)) - 1)
    before = from_units(lines[line]).encode("utf-8")[:head["col"]].decode("utf-8", "ignore")
    at = sum(len(x) + 1 for x in lines[:line]) + len(to_units(before))
    part = max((i for i, (_, start) in enumerate(places) if start <= at), default=None)
    return None if part is None else {"part": part, "at": max(0, at - places[part][0]), "height": head["height"]}


def draft():
    """The text the editor shows right now, with the same checks as on saving."""
    try:
        head, text, places = shown()
        base = read_base(Path(head["path"]))
        parts, labels = from_text(text), [m[0].rstrip()[5:-4].split(": ", 1)[1] for m in PART.finditer(text)]
        fields = []
        for label, (i, value) in zip(labels, parts.items()):
            old = Field(label, 0, 0, base["values"][i - 1], None)
            old.markers = [{"marker": m} for m in NOTE.findall(old.value)] if base["subject"] == "matan" else []
            fields.append({"label": label, "value": from_units(value), "problem": problem(old, full(old, value))})
        return {"title": f"{base['subject']} · {base['key']}", "fields": fields, "cursor": cursor(head, text, places)}
    except (OSError, ValueError, IndexError, KeyError):
        return {"title": "Откройте карточку в Neovim", "fields": []}
    except CardError as e:
        return {"title": str(e), "fields": []}


def go_to(part, at):
    """A click in the page: put the cursor of that Neovim on the same place."""
    head, text, places = shown()
    before = text[:places[part][0] + at].split("\n")
    column = len(from_units(before[-1]).encode("utf-8", "ignore"))
    quote = lambda v: "'" + str(v).replace("'", "''") + "'"
    ask = f"luaeval('StudyCards.go(_A[1], _A[2], _A[3])', [{quote(head['path'])}, {len(before)}, {column}])"
    subprocess.run(["nvim", "--server", head["server"], "--remote-expr", ask], capture_output=True, timeout=3, check=True)


class Preview(http.server.BaseHTTPRequestHandler):
    FILES = {"/": ("tools/cards-preview.html", "text/html"), "/card-text.js": ("shared/card-text.js", "text/javascript"),
             "/theme.css": ("shared/theme.css", "text/css")}

    asked = time.monotonic()

    def do_GET(self):
        Preview.asked = time.monotonic()
        if self.path == "/card.json":
            body, kind = json.dumps(draft(), ensure_ascii=False).encode("utf-8", "replace"), "application/json"
        elif self.path in self.FILES:
            name, kind = self.FILES[self.path]
            body = (ROOT / name).read_bytes()
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        # Another site can neither set this type without asking nor use this host name.
        size = int(self.headers.get("Content-Length") or 0)
        if (self.path, self.headers.get("Content-Type"), self.headers.get("Host")) != (
                "/go", "application/json", f"127.0.0.1:{PORT}") or size > 200:
            return self.send_error(403)
        try:
            place = json.loads(self.rfile.read(size))
            go_to(abs(int(place["part"])), abs(int(place["at"])))
        except (OSError, ValueError, TypeError, KeyError, IndexError, subprocess.SubprocessError):
            return self.send_error(409)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


class PreviewServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"  # on Windows it would let two programs share the port
    daemon_threads = True


def preview():
    global PORT
    PORT = preview_port()
    try:
        server = PreviewServer(("127.0.0.1", PORT), Preview)
    except OSError:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/card.json", timeout=3) as answer:
                ours = "fields" in json.load(answer)
        except (OSError, ValueError):
            ours = False
        if not ours:
            raise CardError(f"Порт {PORT} занят другой программой.")
        return print(f"http://127.0.0.1:{PORT}/")
    print(f"http://127.0.0.1:{PORT}/", flush=True)

    # An open page asks all the time, a hidden one at least once a minute.
    def stop_when_unused():
        while time.monotonic() - Preview.asked < IDLE:
            time.sleep(5)
        server.shutdown()

    threading.Thread(target=stop_when_unused, daemon=True).start()
    server.serve_forever()


# --- the button on the site ------------------------------------------------------------------

CONFIG = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "study-cards.json"
TERMINALS = {"kitty": [], "foot": [], "ghostty": ["-e"], "alacritty": ["-e"], "wezterm": ["start", "--"], "konsole": ["-e"],
             "gnome-terminal": ["--"], "kgx": ["--"], "ptyxis": ["--"], "xfce4-terminal": ["-x"], "st": ["-e"], "xterm": ["-e"]}


def preview_port(value=None):
    # Optional per-user port: leave the default unchanged for other installations.
    if value is None:
        try:
            value = json.loads(CONFIG.read_text(encoding="utf-8")).get("preview_port", DEFAULT_PORT)
        except OSError:
            value = DEFAULT_PORT
    try:
        port = int(value)
    except (ValueError, TypeError):
        raise CardError("Порт предпросмотра должен быть числом от 1024 до 65535.")
    if not 1024 <= port <= 65535:
        raise CardError("Порт предпросмотра должен быть числом от 1024 до 65535.")
    return port


def install(terminal=None, port=None):
    if not sys.platform.startswith("linux"):
        raise CardError("Кнопка на сайте пока работает только в Linux. Команда :Cards работает везде.")
    names = [terminal] if terminal else [os.environ.get("TERMINAL"), *TERMINALS]
    terminal = next((n for n in names if n and shutil.which(n)), None)
    if not terminal:
        raise CardError("Терминал не найден. Укажите его: cards.py install kitty")
    for name in ("nvim", "gh", "xdg-mime"):
        if not shutil.which(name):
            raise CardError(f"Не найдена программа {name}.")
    # A program started by the browser may not see the PATH of the shell.
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    port = preview_port(port)
    CONFIG.write_text(json.dumps({"terminal": terminal, "path": os.environ["PATH"], "preview_port": port}), encoding="utf-8")
    apps = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share") / "applications"
    apps.mkdir(parents=True, exist_ok=True)
    # xdg-open 1.2.1 does not understand quotes in Exec and opens the browser instead: use them only when needed.
    quote = lambda v: v if re.fullmatch(r"[\w/.+-]+", v) else (
        '"' + re.sub(r'(["`$\\])', r"\\\1", v).replace("\\", "\\\\").replace("%", "%%") + '"')
    (apps / "study-cards.desktop").write_text(
        "[Desktop Entry]\nType=Application\nName=Study Trainers: карточка в Neovim\nNoDisplay=true\n"
        f"Exec={quote(sys.executable)} {quote(str(Path(__file__).resolve()))} url %u\n"
        "MimeType=x-scheme-handler/study-cards;\n", encoding="utf-8")
    subprocess.run(["xdg-mime", "default", "study-cards.desktop", "x-scheme-handler/study-cards"], check=True)
    if shutil.which("update-desktop-database"):
        subprocess.run(["update-desktop-database", str(apps)])
    return f"Готово. Кнопка на сайте откроет Neovim в {terminal}. Предпросмотр: http://127.0.0.1:{port}/"


def nvim_lua(url):
    """Any web page can send such an address, so only a trainer, a plain card key and a number pass."""
    m = re.fullmatch(r"study-cards://([a-z]+)/([^/]+)/([0-9]{1,3})/?", url)
    title = re.fullmatch(r"study-cards://([a-z]+)/title/([^/]+)/?", url)
    plugin = ROOT / "tools/nvim/plugin/study-cards.lua"
    quote = lambda s: json.dumps(s, ensure_ascii=False)
    load = f"dofile({quote(str(plugin))}) "
    if title:
        subject, value = title[1], urllib.parse.unquote(title[2])
        if subject not in BANKS or not 1 <= len(value) <= 150 or any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise CardError("Неверное название карточки.")
        return load, f"StudyCards.select({quote(subject)}, {quote(value)})"
    if m and m[1] == "all" and m[2] == "pick" and int(m[3]) == 0:
        return load, "StudyCards.select()"
    key = urllib.parse.unquote(m[2]) if m else ""
    if not m or m[1] not in BANKS or not re.fullmatch(r"[\w№ .-]{1,60}", key):
        raise CardError("Неверный адрес карточки.")
    if key == "pick" and int(m[3]) == 0:
        return load, f"StudyCards.select({quote(m[1])})"
    return load, f"StudyCards.open({quote(m[1])}, {quote(key)}, {int(m[3])})"


def running_nvim():
    """Sockets of running Neovims: the one used last, then from the newest."""
    uid = os.getuid()
    runs = {Path(f"/run/user/{uid}")}
    if os.environ.get("XDG_RUNTIME_DIR"):
        runs.add(Path(os.environ["XDG_RUNTIME_DIR"]))
    candidates = {p for run in runs for p in run.glob("nvim.*")}
    candidates.update(Path("/tmp").glob(f"nvim.{os.environ.get('USER', '')}/*/nvim.*"))
    # The browser handler may have no XDG_RUNTIME_DIR. Only try this user's sockets.
    found = []
    for path in candidates:
        try:
            info = path.stat()
            if stat.S_ISSOCK(info.st_mode) and info.st_uid == uid:
                found.append((path, info.st_mtime))
        except OSError:
            pass  # Neovim can exit while we are discovering sockets.
    found = [path for path, _ in sorted(found, key=lambda pair: -pair[1])]
    try:
        last = (CACHE / "server").read_text(encoding="utf-8").strip()
    except OSError:
        last = ""
    return sorted(map(str, found), key=lambda p: p != last)


def open_url(url):
    load, call = nvim_lua(url)
    try:
        config = json.loads(CONFIG.read_text(encoding="utf-8"))
    except OSError:
        raise CardError("Сначала выполните cards.py install.")
    terminal = config["terminal"]
    os.environ["PATH"] = config["path"]
    ask = "luaeval('" + f"(function() {load}return {call} end)()".replace("'", "''") + "')"
    log = [url]
    import fcntl  # Browser integration is Linux-only.
    CACHE.mkdir(parents=True, exist_ok=True)
    command = ["nvim", "-c", f"lua {load}{call}"]
    try:
        # Serialize simultaneous browser clicks until the first Neovim is ready.
        with (CACHE / "kitty-open.lock").open("a") as lock:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            servers = running_nvim()
            target = None
            kitty_windows = {}
            if Path(terminal).name == "kitty":
                target = kitty_session(ROOT, terminal, command)
                socket, name, tabs, started = target
                log.append(f"сессия kitty: {name}")
                if started:
                    # The dedicated session already received this card in its startup command.
                    # Its sole child is Neovim; never add a second editor or a bootstrap shell.
                    log.append(f"Neovim — единственное окно новой сессии kitty {name}: {started}")
                    kitty_focus_window(socket, started)
                    from cards_desktop import kitty_state, session_tabs
                    until = time.monotonic() + 4
                    while time.monotonic() < until:
                        tabs = session_tabs(kitty_state(socket), name)
                        if any(nvim_in_session(server, socket, tabs) for server in running_nvim()):
                            break
                        time.sleep(.12)
                    return
                kitty_windows = {server: wid for server in running_nvim()
                                 if (wid := nvim_kitty_window(server, socket, tabs))}
                servers = list(kitty_windows)
            for server in servers:
                try:
                    answer = subprocess.run(["nvim", "--server", server, "--remote-expr", ask],
                                            capture_output=True, text=True, timeout=3)
                    text = (answer.stdout + answer.stderr).strip()
                except subprocess.TimeoutExpired:
                    text = "не ответил за 3 секунды"
                log.append(f"{server}: {text}")
                if text == "ok":
                    if target:
                        kitty_focus_window(socket, kitty_windows[server])
                    break
            else:
                if target:
                    wid = kitty_launch_nvim(socket, name, tabs, ROOT, command)
                    log.append(f"Neovim в существующей вкладке сессии kitty {name}: {wid}")
                    # Wait for the new server so a queued click won't create a second editor.
                    from cards_desktop import kitty_state, session_tabs
                    until = time.monotonic() + 4
                    while time.monotonic() < until:
                        tabs = session_tabs(kitty_state(socket), name)
                        if any(nvim_in_session(server, socket, tabs) for server in running_nvim()):
                            break
                        time.sleep(.12)
                else:
                    log.append(f"новое окно: {terminal}")
                    subprocess.Popen([terminal, *TERMINALS.get(Path(terminal).name, ["-e"]), *command],
                                     start_new_session=True)
    except DesktopError as e:
        log.append(str(e))
        raise CardError(str(e)) from e
    finally:
        (CACHE / "open.log").write_text("\n".join(log) + "\n", encoding="utf-8")


def main(argv):
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    try:
        if len(argv) == 2 and argv[0] == "list":
            for card in fetch(argv[1])[2]:
                print(card.key, " ".join(re.sub(r"<[^>]*>", "", from_units(card.title)).split())[:110], sep="\t")
        elif len(argv) == 3 and argv[0] == "open":
            print(open_card(argv[1], argv[2]))
        elif len(argv) == 2 and argv[0] == "save":
            print(save(argv[1]))
        elif argv[:1] == ["install"] and len(argv) < 4:
            print(install(*argv[1:]))
        elif len(argv) == 2 and argv[0] == "url":
            open_url(argv[1])
        elif argv == ["preview"]:
            preview()
        elif len(argv) >= 3 and argv[0] == "preview-window":
            if argv[1] != f"http://127.0.0.1:{preview_port()}/":
                raise CardError("Неверный URL предпросмотра.")
            try:
                launch_preview(argv[1], argv[2:])
            except (OSError, DesktopError) as e:
                raise CardError(str(e)) from e
        else:
            print(__doc__)
            return 2
    except CardError as e:
        print(e, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
