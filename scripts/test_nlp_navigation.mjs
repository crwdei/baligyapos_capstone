// Source-level integration guards for Phase 2, not a native UI/device test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url);
const ts=require('typescript');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const files=['app/_layout.tsx','app/activate.tsx','app/ai-setup.tsx','app/(tabs)/index.tsx','app/(tabs)/settings.tsx'];
const failures=[];let checks=0;
function check(name,fn){checks++;try{fn()}catch(e){failures.push({name,message:e.message.split(". Input:")[0].slice(0,400)})}}
for(const file of files){
 const source=fs.readFileSync(path.join(root,file),'utf8');
 const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 check(`${file}: no obsolete Qwen / llama.rn imports`,()=>{
  for(const statement of ast.statements)if(ts.isImportDeclaration(statement))assert(!/aiService|aiContextService|llama\.rn/.test(statement.moduleSpecifier.text));
 });
 check(`${file}: no dynamic aiService imports`,()=>assert(!/import\s*\(\s*["'][^"']*aiService/.test(source)));
}
const home=fs.readFileSync(path.join(root,files[3]),'utf8');
check('dashboard: NLP session and response guard',()=>{assert.match(home,/createNlpSession/);assert.match(home,/\.ask\(db, text\)/);assert.match(home,/chatRequestRef/)});
check('dashboard: lifecycle clears context',()=>{assert.match(home,/AppState\.addEventListener/);assert.match(home,/nlpSession\.current\.reset\(\)/);assert.match(home,/onRequestClose=\{closeChat\}/);assert.match(home,/onPress=\{clearChat\}/)});
check('dashboard: no Qwen auto-start in refresh',()=>assert(!/autoStartAI/.test(home)));
const layout=fs.readFileSync(path.join(root,files[0]),'utf8');
check('root: preserve PIN gate before tabs',()=>{
 const tabsTarget=layout.includes('navigateToGate("(tabs)", "/(tabs)")')?'navigateToGate("(tabs)", "/(tabs)")':'router.replace("/(tabs)")';
 assert(layout.indexOf('await getOwnerPinMustChange(db)')>layout.indexOf('if (res.expired)'));
 assert(layout.indexOf('await getOwnerPinMustChange(db)')<layout.indexOf(tabsTarget));
});
const activate=fs.readFileSync(path.join(root,files[1]),'utf8');
check('activation: same license/PIN policy',()=>{assert.match(activate,/activateOrExtendLicense/);assert.match(activate,/assistantLandingRoute/);assert.match(activate,/getOwnerPinMustChange/)});
const setup=fs.readFileSync(path.join(root,files[2]),'utf8');
check('setup: Qwen setup eliminated, graceful redirect preserved',()=>{
 assert(!/QwenSetupScreen/.test(setup));
 assert.match(setup,/assistantLandingRoute/);
 assert.match(setup,/checkLicense/);
 assert.match(setup,/getOwnerPinMustChange/);
});
const settings=fs.readFileSync(path.join(root,files[4]),'utf8');
check('settings: Qwen controls eliminated, offline assistant active',()=>{
 assert(!/QwenSettingsSection/.test(settings));
 assert.match(settings,/Offline Assistant/);
});
check('NLP: no model/network/write calls',()=>{
 for(const name of fs.readdirSync(path.join(root,'src/services/nlp'))){
  const source=fs.readFileSync(path.join(root,'src/services/nlp',name),'utf8');
  assert(!/aiService|llama\.rn|fetch\(|XMLHttpRequest|\.runAsync\(|\.execAsync\(|AsyncStorage|SecureStore|logUnmatchedQuery/.test(source),name);
 }
});
check('legacy model cleanup: routine implemented and gated as disabled',()=>{
 const cleanupSource=fs.readFileSync(path.join(root,'src/services/legacyModelCleanup.ts'),'utf8');
 assert.match(cleanupSource,/LEGACY_MODEL_CLEANUP_ENABLED\s*=\s*false/);
 assert.match(cleanupSource,/qwen2\.5\.gguf/);
 assert.match(cleanupSource,/qwen2\.5\.dlstate\.json/);
 assert(!/DROP|DELETE FROM|rmdir/i.test(cleanupSource));
});
console.log(JSON.stringify({evidence:'source guards only; native navigation NOT TESTED',checks,failures},null,2));
if(failures.length)process.exitCode=1;
