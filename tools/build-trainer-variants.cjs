/* Compile independent CommonJS factories to a classic-script facade.
 * No external build dependency, browser imports, network requests or changed load order. */
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),vars=path.join(root,'shared','variants');
const factory=name=>{
  const source=fs.readFileSync(path.join(vars,name+'.js'),'utf8');
  const match=source.match(/module\.exports=(function\([\s\S]+\});\s*$/);
  if(!match)throw Error('Invalid variant module: '+name);
  return match[1];
};
const output=`/* GENERATED from shared/variants/*.js; run node tools/build-trainer-variants.cjs. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerVariants=api;
})(typeof window==='object'?window:globalThis,function(root){
  'use strict';
  const labels=(typeof module==='object'&&module.exports?require('./labels.js'):root.TrainerLabels).variant;
  const element=(typeof module==='object'&&module.exports?require('./dom.js'):root.TrainerDom).resolveId;
  const schema=(${factory('parser')})();
  const operations=(${factory('operations')})(schema);
  const controls=(${factory('controls')})(labels,element);
  const storage=(${factory('storage')})(root,labels,schema,operations,controls.renderHistoryRows);
  const navigation=(${factory('navigation')})(root);
  const timer=(${factory('timer')})(root);
  const {normalize,parse,errors,entryKey}=schema;
  return {create:storage.create,normalize,parse,labels,errors,entryKey,...controls,...navigation,...timer};
});
`;
const target=path.join(root,'shared','trainer-variants.js');
if(process.argv.includes('--check')){
  if(fs.readFileSync(target,'utf8')!==output){console.error('trainer-variants.js is out of sync; rebuild it');process.exitCode=1}
}else fs.writeFileSync(target,output);
