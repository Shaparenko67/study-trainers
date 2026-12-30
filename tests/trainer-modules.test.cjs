// Deterministic behaviour of the shared building blocks, without a DOM or a browser.
// These are the contracts a new trainer composes: tabs, variant header, grades, journal, clipboard, codes.
// Run: node --test tests/trainer-modules.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');

const Shell = require('../shared/trainer-shell.js');
const Assessment = require('../shared/trainer-assessment.js');
const Journal = require('../shared/trainer-journal.js');
const Clipboard = require('../shared/trainer-clipboard.js');
const Variants = require('../shared/trainer-variants.js');

const count = (haystack, needle) => haystack.split(needle).length - 1;

test('табы: роли, подписи, ARIA, экранирование', () => {
  const html = Shell.tabs([
    { id: 'pred', role: 'theory', panel: 'p1' },
    { id: 'exam', role: 'variants', attrs: 'data-tab="ticket"' },
    { role: 'review', label: 'Мой разбор', description: '<черновик>' }
  ]);
  assert.equal(count(html, '<button'), 3);
  assert.match(html, /data-trainer-tab="theory" id="pred" aria-controls="p1" role="tab" aria-selected="true"/);
  assert.match(html, /data-trainer-tab="variants" id="exam"/);
  assert.match(html, />Варианты</);
  assert.match(html, /data-tab="ticket"/);
  assert.match(html, />Мой разбор<small>&lt;черновик&gt;<\/small></);
  assert.equal(count(html, 'aria-selected="true"'), 1);
});

test('табы: незнакомый селектор роли даёт подпись из role и не ломает разметку', () => {
  const html = Shell.tabs([{ role: 'custom"><b', selected: true }]);
  assert.match(html, /data-trainer-tab="custom&quot;&gt;&lt;b"/);
  assert.match(html, /aria-selected="true"/);
  assert.doesNotMatch(html, /<b>/);
});

test('шапка варианта: канонические id, однократность, отсутствие лишних alert', () => {
  const html = Shell.variantHeader();
  for (const id of ['newticket', 'ticket-code-form', 'ticket-code', 'ticket-code-submit', 'ticket-code-summary',
    'ticket-code-disclosure', 'ticket-history-summary', 'ticket-history-count', 'ticket-history-list',
    'ticket-close', 'ticket-finish', 'ticket-repeat', 'ticket-progress', 'ticket-empty']) {
    assert.equal(count(html, `id="${id}"`), 1, `id ${id} должен быть ровно один`);
  }
  assert.equal(count(html, 'role="alert"'), 2, 'по умолчанию два сообщения: код и хранилище');
  assert.match(html, /role="alert" hidden id="ticket-code-error"/);
  assert.match(html, /role="alert" hidden id="ticket-storage-error"/);
  assert.doesNotMatch(html, /id="undefined"|id="null"/);
});

test('шапка варианта: переопределение id, отключение кнопки и экранирование подсказки', () => {
  const html = Shell.variantHeader({
    ids: { complete: null, codeError: 'code-error', codeHelp: 'help', random: 'shuffle' },
    codeHelp: '<code>N8</code>',
    codePlaceholder: 'N1-N2',
    randomLabel: 'Случайный'
  });
  assert.equal(count(html, 'Завершить вариант'), 0, 'ids.complete=null убирает кнопку');
  assert.match(html, /id="shuffle"[^>]*>Случайный</);
  assert.equal(count(html, 'role="alert"'), 2);
  assert.match(html, /aria-describedby="help code-error"/);
  assert.match(html, /id="code-error"/);
  assert.match(html, /<p class="meta trainer-variant-help" id="help"><code>N8<\/code><\/p>/);
});

test('оценки: три канонические подписи и строгий разбор значения', () => {
  assert.deepEqual([...Assessment.labels], ['Повторить', 'С подсказкой', 'Самостоятельно']);
  assert.deepEqual(Assessment.GRADES, { REPEAT: 0, HELP: 1, INDEPENDENT: 2 });
  for (const value of [0, 1, 2]) assert.equal(Assessment.normalize(value), value);
  for (const value of ['0', '1', 1.5, -1, 3, true, null, undefined, NaN]) assert.equal(Assessment.normalize(value), null, String(value));
  assert.equal(Assessment.label(2), 'Самостоятельно');
  assert.equal(Assessment.label('2'), '');
});

test('оценки: подсказки не отменяют ручную самостоятельную оценку', () => {
  assert.equal(Assessment.manualHints(2, 7), 0);
  assert.equal(Assessment.manualHints(1, 7), 7);
  assert.equal(Assessment.manualHints(0, 7), 7);
  assert.equal(Assessment.canMarkIndependent({}), true);
  assert.equal(Assessment.canMarkIndependent({ helpSeen: true }), false);
  assert.equal(Assessment.canMarkIndependent({ helpSeen: true, completedBeforeReveal: true }), true);
});

test('оценки: кнопки только с data-атрибутами, значения экранируются', () => {
  const html = Assessment.buttons(grade => ({ attrs: { 'data-r': grade } }));
  assert.deepEqual([...html.matchAll(/data-assessment-grade="(\d)"/g)].map(m => m[1]), ['0', '1', '2']);
  assert.equal(count(html, 'type="button"'), 3);
  assert.match(Assessment.button(1), />С подсказкой</);
  assert.match(Assessment.button(1, { attrs: { 'data-x': 'a"b' } }), /data-x="a&quot;b"/);
  assert.throws(() => Assessment.button(5), TypeError);
  assert.throws(() => Assessment.button(1, { attrs: { class: 'x' } }), TypeError);
  assert.match(Assessment.panel({ heading: '<b>' }), /&lt;b&gt;/);
});

test('журнал: свёрнутая рамка, безопасный счётчик и область', () => {
  const html = Journal.fold('<p>заметка</p>', { count: 3, scope: 'du:<7>', className: 'u-notes' });
  assert.match(html, /^<details class="trainer-journal-panel u-notes" data-trainer-journal data-journal-scope="du:&lt;7&gt;"/);
  assert.match(html, /Журнал ошибок <span data-journal-count>\(3\)<\/span>/);
  assert.match(html, /<p>заметка<\/p>/);
  assert.doesNotMatch(html, / open/);
  assert.match(Journal.fold('', { count: -5 }), /\(0\)/);
  assert.match(Journal.fold('', { count: 'abc' }), /\(0\)/);
  assert.match(Journal.fold('', { count: '2.7' }), /\(2\)/);
});

test('копирование: подпись по умолчанию, экранирование и классы', () => {
  const html = Clipboard.button('condition');
  assert.match(html, /data-copy-title="Условие"/);
  assert.match(html, /aria-label="Копировать: Условие"/);
  assert.match(html, /class="theorem-copy trainer-clipboard-button /);
  assert.match(Clipboard.button('solution', { title: 'Разбор "схемы"', className: 'ee-copy' }),
    /data-copy-title="Разбор &quot;схемы&quot;"/);
  assert.match(Clipboard.button('unknown-kind'), /data-copy-title="unknown-kind"/);
});

test('код варианта: разбор, нормализация, пределы и ошибки', () => {
  const resolve = token => ({ kind: 'p', id: token });
  const parsed = Variants.parse(' a, b - c ', { resolveToken: resolve });
  assert.deepEqual(parsed.entries.map(entry => entry.id), ['A', 'B', 'C']);
  assert.equal(parsed.code, 'A-B-C');
  assert.equal(Variants.parse('x', { resolveToken: resolve, codeFor: entries => 'K:' + entries[0].id }).code, 'K:X');
  assert.equal(Variants.parse(Array.from({ length: 30 }, (_, i) => 'n' + i).join(' '), { resolveToken: resolve }).entries.length, 30);

  assert.throws(() => Variants.parse('', { resolveToken: resolve }), /Укажи от 1 до 30/);
  assert.throws(() => Variants.parse(' ', { resolveToken: resolve }), /Укажи от 1 до 30/);
  assert.throws(() => Variants.parse(Array.from({ length: 31 }, (_, i) => 'n' + i).join(' '), { resolveToken: resolve }), /Укажи от 1 до 30/);
  assert.throws(() => Variants.parse('a'.repeat(513), { resolveToken: resolve }), /Укажи от 1 до 30/);
  assert.throws(() => Variants.parse('a a', { resolveToken: resolve }), /не должны повторяться/);
  assert.throws(() => Variants.parse('zzz', { resolveToken: () => null }), /Неизвестный номер/);
  assert.throws(() => Variants.parse('', { resolveToken: resolve, errors: { size: 'Свой текст' } }), /Свой текст/);
  assert.throws(() => Variants.parse('a', { resolveToken: resolve, validateTokens: () => 'Нельзя так' }), /Нельзя так/);
  assert.throws(() => Variants.parse('a', { resolveToken: resolve, validateTokens: () => false }), /Неизвестный номер/);
});

test('идентичность карточки в варианте не зависит от типа id', () => {
  assert.equal(Variants.entryKey({ kind: 'p', id: 7 }), 'p:7');
  assert.equal(Variants.entryKey({ kind: 'T', id: 'T3' }), 'T:T3');
  assert.equal(Variants.labels.random, 'Новый вариант');
  assert.equal(Variants.labels.complete, 'Завершить вариант');
});
