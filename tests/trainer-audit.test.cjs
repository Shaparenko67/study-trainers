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
  assert.ok(Array.isArray(baseline.warnings));
  for (const entry of baseline.warnings) assert.match(entry, /^[a-z-]+ \| /, `Некорректная запись планки: ${entry}`);
});

test('новая реализация в том же файле не скрывается наличием TrainerGradeStore',()=>{
 const {gradeWriteFindings}=require('../tools/audit-trainers.cjs');
 const item=allowlist.gradeCodecs.find(x=>x.file==='matan/index.html');
 const src=fs.readFileSync(path.join(ROOT,item.file),'utf8');
 assert.equal(gradeWriteFindings(item.file,src).filter(x=>x.severity==='warning').length,0);
 const additional=src+'\nfunction writeRating(){return 123;}';
 assert.equal(gradeWriteFindings(item.file,additional).filter(x=>x.severity==='warning').length,1);
 const changed=src.replace('function writeCanonical(){','function writeCanonical(){let injected=1;');
 assert.ok(gradeWriteFindings(item.file,changed).some(x=>x.severity==='warning'));
});

test('исключение старого модуля не действует при повторном подключении',()=>{
 const {strictSeverity}=require('../tools/audit-trainers.cjs');
 const file='shared/theorem-copy.js',src=fs.readFileSync(path.join(ROOT,file),'utf8');
 assert.equal(strictSeverity(file,src,[]),'info');
 assert.equal(strictSeverity(file,src,['<script src="../shared/theorem-copy.js"></script>']),'warning');
 assert.equal(strictSeverity('shared/new.js','const x=1;',[]),'warning');
});

test('явные классы страниц ограничены архивом и справочником и объяснены',()=>{
 assert.deepEqual(allowlist.pageRoles.map(x=>[x.subject,x.kind]),[['java','archived-quiz'],['glossary','reference']]);
 for(const x of allowlist.pageRoles){assert.ok(x.reason.trim());assert.ok(x.required.length>0)}
 for(const x of allowlist.gradeCodecs){assert.match(x.sha256,/^[a-f0-9]{64}$/);assert.ok(x.reason.trim())}
});

test('external subject bank and adapter are audited, not invisible when moved out of HTML',()=>{
 const os=require('node:os'),cp=require('node:child_process'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'trainer-audit-external-'));
 const write=(f,body)=>{const target=path.join(temp,f);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,body)};
 try{
  for(const name of ['audit-trainers.cjs','audit-allowlist.json'])write('tools/'+name,fs.readFileSync(path.join(ROOT,'tools',name)));
  fs.mkdirSync(path.join(temp,'tests'));write('.github/workflows/trainer-pages.yml','');
  write('shared/theme.css','');write('shared/math-layout.css','');
  write('matan/index.html','<html lang="ru"><script src="bank.js"></script><script src="adapter.js"></script></html>');
  write('matan/bank.js','const invalid = ; const markup = `<a href="missing.pdf">Source</a><img src="missing.png">`;');
  write('matan/adapter.js','function writeRating(){return 123;}');
  const r=JSON.parse(cp.execFileSync(process.execPath,['-e','console.log(JSON.stringify(require("./tools/audit-trainers.cjs").audit()))'],{cwd:temp,encoding:'utf8'}));
  assert.ok(r.findings.some(x=>x.check==='syntax'&&x.file==='matan/bank.js'));
  assert.ok(r.findings.some(x=>x.check==='assets'&&x.file==='matan/bank.js'&&x.message.includes('missing.pdf')));
  assert.ok(r.findings.some(x=>x.check==='a11y'&&x.file==='matan/index.html'&&x.message.includes('alt')));
  assert.ok(r.findings.some(x=>x.check==='grade-write'&&x.file==='matan/adapter.js'));
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
});
