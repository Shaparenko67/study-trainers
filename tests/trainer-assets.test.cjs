const test=require('node:test'),assert=require('node:assert/strict');
const {fingerprint,rewrite,assetURL,eligible}=require('../tools/version-shared-assets.cjs');
test('asset filenames contain content digests; releases do not alias changed bytes',()=>{
 const name='shared/trainer-card.js',a=fingerprint(name,Buffer.from('old')),b=fingerprint(name,Buffer.from('new'));
 assert.match(a,/^shared\/trainer-card\.[0-9a-f]{16}\.js$/);
 assert.notEqual(a,b);assert.equal(a,fingerprint(name,Buffer.from('old')));
 assert.equal(eligible(a),false);assert.equal(eligible('diffeq/grade-storage.js'),true);assert.equal(eligible('account/account.js'),true);assert.equal(eligible('archive/files/x.js'),false);assert.equal(eligible('shared/vendor/katex/katex.min.js'),false);
});
test('Pages rewriter fingerprints relative script and stylesheet URLs only',()=>{
 const mapping=new Map([['shared/card.js','shared/card.abcd.js'],['shared/theme.css','shared/theme.ef01.css']]);
 const html='<script src="../shared/card.js?v=3"></script><link rel="stylesheet" href="../shared/theme.css?v=2"><script>const text="<link href=\\\"../shared/theme.css\\\">";</script><a href="../shared/card.js">download</a>';
 const out=rewrite(html,'matan/index.html',mapping);
 assert.match(out,/src="\.\.\/shared\/card\.abcd\.js"/);
 assert.match(out,/href="\.\.\/shared\/theme\.ef01\.css"/);
 assert.match(out,/<a href="\.\.\/shared\/card\.js">/);
 assert.equal(assetURL('shared/editor.html','card.js?v=1',mapping),'card.abcd.js');
 assert.equal(assetURL('matan/index.html','https://example.com/card.js',mapping),'https://example.com/card.js');
 assert.equal(assetURL('matan/index.html','../shared/card.js?mode=1&v=2#x',mapping),'../shared/card.abcd.js?mode=1#x');
});

test('voice worker URL is pinned to the same asset revision',()=>{
 const mapping=new Map([['shared/voice.js','shared/voice.abcd.js'],['shared/voice-worker.js','shared/voice-worker.ef01.js']]);
 assert.equal(rewrite('<script src="../shared/voice.js?v=1"></script>','matan/index.html',mapping),
 '<script src="../shared/voice.abcd.js" data-worker-src="voice-worker.ef01.js"></script>');
});
