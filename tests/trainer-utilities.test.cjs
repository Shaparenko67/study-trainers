const test=require('node:test'),assert=require('node:assert/strict');
const escape=require('../shared/escape.js'),storage=require('../shared/storage.js'),dom=require('../shared/dom.js'),labels=require('../shared/labels.js');
const makeStorage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}};
test('shared escaping retains legacy text and quoted-attribute contracts',()=>{
  assert.equal(escape.html("&<>\"'"),'&amp;&lt;&gt;&quot;&#39;');
  assert.equal(escape.text("&<>\"'"),`&amp;&lt;&gt;"'`);
  assert.equal(escape.doubleQuoted("&<>\"'"),`&amp;&lt;&gt;&quot;'`);
  assert.equal(escape.html(null),'');assert.equal(escape.doubleQuoted(null),'null');
});
test('canonical storage preserves adapter errors and navigation stays local',()=>{
  const localStorage=makeStorage(),TrainerSync=makeStorage(),env={localStorage,TrainerSync};
  assert.equal(storage.synced(env),TrainerSync);assert.equal(storage.synced({localStorage}),localStorage);
  storage.writeJSON(TrainerSync,'canonical',{grade:2});assert.deepEqual(storage.readJSON(TrainerSync,'canonical'),{grade:2});
  const p=storage.position('study-position-fixture-v1',env);
  assert.deepEqual(p.read(),{});assert.equal(p.save('tab','theory'),true);p.save('card','D31');
  assert.deepEqual(p.read(),{tab:'theory',card:'D31'});assert.equal(TrainerSync.getItem('study-position-fixture-v1'),null);
  TrainerSync.setItem('bad','{');assert.throws(()=>storage.readJSON(TrainerSync,'bad',{}),SyntaxError);
  const broken={getItem:()=>null,setItem:()=>{throw Error('quota')}};
  assert.throws(()=>storage.writeJSON(broken,'canonical',{}),/quota/);
  assert.equal(storage.position('position',{localStorage:broken}).save('tab','x'),false);
});
test('DOM utilities retain ID versus query and accept already resolved elements',()=>{
  const e={},doc={getElementById:id=>id==='a'?e:null,querySelector:q=>q==='#a'?e:null};
  assert.equal(dom.byId('a',doc),e);assert.equal(dom.resolveId('a',doc),e);
  assert.equal(dom.query('#a',doc),e);assert.equal(dom.resolve('#a',doc),e);assert.equal(dom.resolve(e,doc),e);
});
test('assessment, navigation and disclosure exports use immutable common labels',()=>{
  assert.equal(require('../shared/trainer-assessment.js').labels,labels.grades);
  assert.equal(require('../shared/trainer-variants.js').labels,labels.variant);
  assert.equal(require('../shared/trainer-card.js').labels,labels.folds);
  assert.equal(require('../shared/trainer-shell.js').labels,labels.tabs);
  assert.ok(Object.isFrozen(labels));assert.ok(Object.isFrozen(labels.grades));
});
test('classic script exports initialize without Node require',()=>{
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  const root={},context=vm.createContext({window:root});
  for(const name of ['escape','storage','dom','labels','trainer-assessment','trainer-card','trainer-clipboard','trainer-journal','trainer-shell','trainer-variants']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../shared',name+'.js'),'utf8'),context,{filename:name+'.js'});
  }
  assert.equal(root.TrainerCard.labels,root.TrainerLabels.folds);
  assert.equal(root.TrainerVariants.labels,root.TrainerLabels.variant);
  assert.match(root.TrainerShell.variantHeader(),/История вариантов/);
});
