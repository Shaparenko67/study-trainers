// Deterministic guard for the audit: no errors, and the known-debt list only shrinks.
// No browser, no network, no dependencies. Run: node --test tests/trainer-audit.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { audit, ROOT } = require('../tools/audit-trainers.cjs');

const baselineFile = path.join(__dirname, 'fixtures/trainer-audit-baseline.json');
const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
const allowlistFile = path.join(ROOT, 'tools/audit-allowlist.json');
const allowlist = JSON.parse(fs.readFileSync(allowlistFile, 'utf8'));

const key = finding => [finding.check, finding.file, finding.message].join(' | ');
const describe = findings => findings.map(finding => `• ${finding.file}: ${finding.message}`).join('\n');

test('аудит не находит ошибок: синтаксис, локальные ссылки, дубли id, ARIA табов', () => {
  const { counts, findings } = audit();
  const errors = findings.filter(finding => finding.severity === 'error');
  assert.equal(counts.error, 0, `Аудит нашёл ошибки:\n${describe(errors)}`);
});

test('технический долг не растёт: новых предупреждений сверх планки нет', () => {
  const { findings } = audit();
  const actual = [...new Set(findings.filter(finding => finding.severity === 'warning').map(key))].sort();
  const expected = [...baseline.warnings].sort();
  const added = actual.filter(entry => !expected.includes(entry));
  const removed = expected.filter(entry => !actual.includes(entry));
  assert.deepEqual(
    { added, removed },
    { added: [], removed: [] },
    [
      added.length ? `Новый долг (исправьте или осознанно добавьте в планку):\n${added.join('\n')}` : '',
      removed.length ? `Долг закрыт — удалите эти строки из tests/fixtures/trainer-audit-baseline.json:\n${removed.join('\n')}` : ''
    ].filter(Boolean).join('\n\n')
  );
});

test('файлы из allowlist существуют и не считаются предупреждением', () => {
  const { findings } = audit();
  for (const entry of allowlist.unused) {
    assert.ok(fs.existsSync(path.join(ROOT, entry.file)), `В allowlist указан несуществующий файл: ${entry.file}`);
    assert.ok(entry.reason?.trim(), `Без причины в allowlist: ${entry.file}`);
    const dead = findings.filter(finding => finding.check === 'dead-code' && finding.file === entry.file);
    assert.equal(dead.length, 1, `Файл ${entry.file} больше не попадает в проверку неиспользуемых — уберите его из allowlist`);
    assert.equal(dead[0].severity, 'info', `Оставленный файл ${entry.file} должен быть заметкой, а не предупреждением`);
    assert.match(dead[0].message, /оставлен намеренно/, `В сообщении нет причины для ${entry.file}`);
  }
});

test('планка содержит только предупреждения и объясняет, как её менять', () => {
  assert.ok(baseline.note?.includes('только опускается'), 'В планке нет правила обновления');
  assert.ok(baseline.howToUpdate, 'В планке нет инструкции по обновлению');
  assert.ok(Array.isArray(baseline.warnings) && baseline.warnings.length > 0);
  for (const entry of baseline.warnings) assert.match(entry, /^[a-z-]+ \| /, `Некорректная запись планки: ${entry}`);
});
