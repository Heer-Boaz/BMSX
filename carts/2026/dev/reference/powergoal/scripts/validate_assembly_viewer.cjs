/* Execute the actual standalone assembly viewer in a limited DOM/event VM.
 * This is deliberately not a browser engine, CSS/layout or accessibility audit.
 * The adapter parses the viewer's generated DOM and dispatches its real events;
 * no replacement implementation of search/navigation/download logic is used.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),outDir=path.join(root,'build/pwrgoal/assembly');
const args=new Set(process.argv.slice(2)),auditOnly=args.has('--audit-only');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const relative=p=>path.relative(root,p).split(path.sep).join('/');
const reportPaths=[
 'logic/recovered-input-validation.json','gameplay/validation.json','animations/original-instruction-validation.json',
 'ball-control/geometry-validation.json','walk-animations/original-instruction-validation.json','player-control/validation.json',
 'ball-control/validation.json','ball-launch/validation.json','contact/validation.json','field/validation.json',
 'keeper/validation.json','keeper/release-validation.json','keeper/lofted-caller-validation.json','keeper-animations/original-instruction-validation.json',
 'match/validation.json','sound-commands/validation.json','announcement/validation.json',
 'presentation/original-instruction-validation.json','presentation/palette-instruction-validation.json',
 'selection/validation.json','ai/validation.json','ai-support/validation.json',
 'ai-animations/original-instruction-validation.json','ai-actions/validation.json','aerial/validation.json',
 'ground-action/validation.json','keeper-deflect/validation.json',
 'player-reaction/validation.json','keeper-reaction/validation.json',
 'team-host/validation.json','native-preview/validation.json','m16-host/validation.json'
].map(p=>'build/pwrgoal/'+p);

function auditSources(extraPaths=[]){
 const records=[];
 for(const name of new Set([...reportPaths,...extraPaths])){
  const file=path.join(root,name);
  if(!fs.existsSync(file)){records.push({report:name,status:'missing-report'});continue;}
  const raw=fs.readFileSync(file),data=JSON.parse(raw),hashes={...(data.sources_sha256||{}),...(data.source_hashes||{}),
   ...(data.source_sha256 && typeof data.source_sha256==='object' ? data.source_sha256 : {})};
  // The host receipt uses "sources" for the same path-to-SHA mapping.
  for(const [p,v] of Object.entries(data.sources||{}))if(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))hashes[p]=v;
  if(data.reconstruction&&data.reconstruction_sha256)hashes[data.reconstruction]=data.reconstruction_sha256;
  const checked=Object.entries(hashes).map(([source,expected])=>{
   const full=path.resolve(root,source),exists=fs.existsSync(full),actual=exists?sha(fs.readFileSync(full)):null;
   return {source:relative(full),expected,actual,status:!exists?'missing-source':actual===expected?'match':'stale'};
  });
  records.push({report:name,report_sha256:sha(raw),reported_passed:data.passed??(data.status===undefined?null:data.status==='passed'),
   status:checked.length===0?'unrecorded':checked.every(x=>x.status==='match')?'current':'stale',
   checked_sources:checked,limitation:checked.length?undefined:'This receipt does not record source hashes; current source freshness cannot be established from it.'});
 }
 const counts={};for(const r of records)counts[r.status]=(counts[r.status]||0)+1;
 const report={audit_completed:true,passed:records.every(r=>r.status==='current'),all_recorded_source_hashes_current:records.every(r=>!['stale','missing-report'].includes(r.status)),
  all_reports_have_source_hashes:records.every(r=>r.checked_sources?.length>0),report_counts:counts,reports:records,
  method:'Recompute each recorded C/header/validator/build source SHA256 from current workspace bytes. Missing hashes remain unrecorded; a report is never retroactively assigned the current hash.',
  scope:'Core original-instruction receipts plus current native/team integration receipts. Table/capture hashes are not treated as source-version evidence.',
  limitations:['A matching recorded source hash proves the receipt names these bytes; it does not rerun or expand its test contract.','Unrecorded freshness is distinct from a stale hash.','Unlisted transitive headers or generated inputs are outside that receipt’s version evidence.']};
 fs.mkdirSync(outDir,{recursive:true});fs.writeFileSync(path.join(outDir,'source-hash-audit.json'),JSON.stringify(report,null,2)+'\n');
 return report;
}

// Only DOM primitives used by the real viewer are supplied. Elements are
// rebuilt by innerHTML, so event navigation and highlight queries see the
// freshly generated nodes, rather than a fixed mock return value.
const decode=s=>s.replace(/&(?:amp|lt|gt|quot|#39);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[x]));
class Element{
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.doc=doc;this.children=[];this.parentElement=null;this.attributes={};this.dataset={};this.listeners={};this._value='';this._text='';this._html='';this._classes=new Set();this.scrolled=0;
  this.classList={add:(...cs)=>cs.forEach(c=>this._classes.add(c)),remove:(...cs)=>cs.forEach(c=>this._classes.delete(c)),contains:c=>this._classes.has(c)};
 }
 setAttribute(k,v){v=String(v);this.attributes[k]=v;if(k==='class')this._classes=new Set(v.split(/\s+/).filter(Boolean));if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase())]=v;if(k==='value')this._value=v;}
 getAttribute(k){return this.attributes[k]??null;}
 get id(){return this.attributes.id||'';}set id(v){this.setAttribute('id',v);}
 get className(){return [...this._classes].join(' ');}set className(v){this.setAttribute('class',v);}
 get value(){return this._value;}set value(v){this._value=String(v);}
 get textContent(){return this._text+this.children.map(c=>typeof c==='string'?c:c.textContent).join('');}
 set textContent(v){this._text=String(v);this.children=[];this._html='';}
 get innerHTML(){return this._html;}set innerHTML(html){this._html=String(html);this._text='';this.children=[];parseFragment(this._html,this);}
 appendChild(c){c.parentElement=this;this.children.push(c);return c;}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
 matches(selector){
  const attr=selector.match(/^\[([^=\]]+)(?:=["']?([^\]"']+)["']?)?\]$/);
  if(attr)return Object.hasOwn(this.attributes,attr[1])&&(attr[2]===undefined||this.attributes[attr[1]]===attr[2]);
  if(selector.startsWith('#'))return this.id===selector.slice(1);
  if(selector.startsWith('.'))return this.classList.contains(selector.slice(1));
  return this.tagName===selector.toUpperCase();
 }
 closest(selector){for(let e=this;e;e=e.parentElement)if(e.matches(selector))return e;return null;}
 querySelectorAll(selector){const out=[];for(const c of this.children){if(typeof c==='string')continue;if(c.matches(selector))out.push(c);out.push(...c.querySelectorAll(selector));}return out;}
 querySelector(s){return this.querySelectorAll(s)[0]||null;}
 scrollIntoView(){this.scrolled++;}
 dispatch(type){const event={type,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
  for(let e=this;e;e=e.parentElement){for(const fn of e.listeners[type]||[])fn(event);if(typeof e['on'+type]==='function')e['on'+type](event);}return event;
 }
 click(){if(this.tagName==='A'&&this.download){this.doc.downloads.push({name:this.download,url:this.href});return;}this.dispatch('click');}
}
function parseFragment(html,parent){
 const stack=[parent],voidTags=new Set(['BR','HR','INPUT','IMG','META','LINK']);
 for(const token of html.matchAll(/<!--[^]*?-->|<\/?[A-Za-z][^>]*>|[^<]+/g)){
  const text=token[0];if(text.startsWith('<!--'))continue;
  if(text.startsWith('</')){const name=text.slice(2,-1).trim().toUpperCase();for(let i=stack.length-1;i>0;i--)if(stack[i].tagName===name){stack.length=i;break;}continue;}
  if(text.startsWith('<')){
   const match=text.match(/^<([\w-]+)([^]*?)\/?\s*>$/);assert(match,'Unsupported generated tag '+text);
   const el=new Element(match[1],parent.doc);
   for(const a of match[2].matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g))el.setAttribute(a[1],decode(a[2]??a[3]??a[4]??''));
   stack.at(-1).appendChild(el);if(!voidTags.has(el.tagName)&&!text.endsWith('/>'))stack.push(el);
  }else stack.at(-1).children.push(decode(text));
 }
}
class Document{
 constructor(){this.downloads=[];this.body=new Element('body',this);}
 createElement(tag){return new Element(tag,this);}
 getElementById(id){return this.body.id===id?this.body:this.body.querySelector('#'+id);}
 querySelectorAll(s){return this.body.querySelectorAll(s);}
}
const inlineScript=html=>[...html.matchAll(/<script(?:\s[^>]*)?>([^]*?)<\/script>/g)].find(m=>!m[0].startsWith('<script id="dataset"'))?.[1];
const maskC=text=>text.replace(/\/\*[^]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,m=>m.replace(/[^\n]/g,' '));

async function validate(){
 const htmlPath='build/pwrgoal/assembly/index.html',html=read(htmlPath),template=read('tools/assembly_viewer.html');
 const dataText=html.match(/<script id="dataset" type="application\/json">([^]*?)<\/script>/)?.[1];
 assert(dataText,'Generated standalone dataset missing');const data=JSON.parse(dataText),script=inlineScript(html);assert(script);
 const audit=auditSources(Object.keys(data.validation_reports));
 const checks=[],issues=[],counts={};
 async function check(name,fn){try{const detail=await fn();checks.push({name,passed:true,...(detail||{})});}catch(e){const problem={name,passed:false,error:String(e.stack||e)};checks.push(problem);issues.push(problem);}}
 const document=new Document();
 for(const [tag,id] of [['script','dataset'],['div','stats'],['input','search'],['select','module'],['div','results'],['nav','list'],['main','main']]){const e=document.createElement(tag);e.id=id;document.body.appendChild(e);}
 const allModules=document.createElement('option');allModules.value='';allModules.textContent='Alle onderdelen';document.getElementById('module').appendChild(allModules);
 document.getElementById('dataset').textContent=dataText;
 const location={hash:''},windowListeners={},timers=[],objects=new Map(),revoked=[];let serial=0;
 const history={replaceState(_state,_title,hash){location.hash=hash;}};
 const sandbox={console,document,location,history,Blob,URL:{createObjectURL(blob){const url='blob:viewer-test/'+(++serial);objects.set(url,blob);return url;},revokeObjectURL(url){revoked.push(url);objects.delete(url);}},
  setTimeout(fn,delay){timers.push({fn,delay});return timers.length;},window:{addEventListener(type,fn){(windowListeners[type]??=[]).push(fn);}}};
 const context=vm.createContext(sandbox),evaluate=code=>vm.runInContext(code,context,{timeout:10000});
 const e=id=>document.getElementById(id),select=id=>evaluate('select('+JSON.stringify(id)+')');
 const current=()=>evaluate('current.id'),shown=()=>e('list').querySelectorAll('[data-id]').map(n=>n.dataset.id);
 const click=(attribute,value)=>{const node=e('main').querySelectorAll('['+attribute+']').find(x=>x.getAttribute(attribute)===String(value));assert(node,attribute+'='+value);node.click();return node;};
 const tab=value=>click('data-tab',value);
 const defaultRecord=data.records.find(r=>r.c_function==='powergoal_decode_player_direction');assert(defaultRecord);
 evaluate(script);

 await check('source_hash_audit_is_complete_and_current',()=>{assert.equal(audit.passed,true,'Missing/stale report or source hashes: '+JSON.stringify(audit.reports.filter(r=>r.status!=='current').map(r=>({report:r.report,status:r.status,sources:r.checked_sources?.filter(s=>s.status!=='match').map(s=>s.source)}))));assert.equal(audit.all_reports_have_source_hashes,true);return {reports:audit.reports.length,recorded_sources:audit.reports.reduce((n,r)=>n+r.checked_sources.length,0)};});
 await check('standalone_script_matches_current_template',()=>{assert.equal(script,inlineScript(template));assert(!/__ASSEMBLY_DATA__/.test(dataText));return {generated_html_sha256:sha(html),template_sha256:sha(template)};});
 await check('boot_and_initial_pair',()=>{assert.equal(current(),defaultRecord.id);assert.equal(shown().length,data.records.length);assert.equal(e('module').children.length,new Set(data.records.map(r=>r.module)).size+1);assert(e('asm-code'));assert(e('c-code'));assert(e('main').textContent.includes(defaultRecord.c_function));});
 await check('public_header_function_coverage',()=>{
  const declared=[];for(const name of fs.readdirSync(path.join(root,'logic')).filter(n=>/^recovered_.*\.h$/.test(n))){const text=maskC(read('logic/'+name));for(const m of text.matchAll(/\b(powergoal_[a-zA-Z0-9_]+)\s*\([^;{}]*?\)\s*;/g))declared.push({function:m[1],header:'logic/'+name});}
  const mapped=new Map();for(const r of data.records)for(const fn of [r.c_function,...r.aliases]){if(!mapped.has(fn))mapped.set(fn,[]);mapped.get(fn).push(r);}
  const missing=declared.filter(d=>!mapped.has(d.function));
  const unclassified=declared.filter(d=>mapped.has(d.function)&&mapped.get(d.function).every(r=>!r.instruction_addresses.length&&r.role!=='host-adapter'));
  counts.public_functions=new Set(declared.map(d=>d.function)).size;
  assert.deepEqual(missing,[],'Public C declarations absent from mapping/host-adapter list');assert.deepEqual(unclassified,[],'Empty ROM mapping is not labelled host-adapter');assert.deepEqual(data.unmapped_public_core_functions,[]);assert.deepEqual(data.pending_maps,[]);
  return {public_functions:counts.public_functions,host_adapter_records:data.records.filter(r=>r.role==='host-adapter').length};
 });
 await check('embedded_sources_and_function_definitions',()=>{
  for(const r of data.records){const source=read(r.c_source);assert.equal(data.sources[r.c_source],source,r.id+' stale embedded module');assert.equal(r.c_source_sha256,sha(source),r.id+' stale C source hash');assert(source.includes(r.c_definition.text),r.id+' C definition absent');assert(r.c_definition.text.includes(r.c_function+'(')||new RegExp(r.c_function+'\\s*\\(').test(r.c_definition.text));for(const alias of r.aliases)assert(source.includes(r.alias_definitions[alias].text),r.id+' alias source');}
  return {records:data.records.length,sources:Object.keys(data.sources).length};
 });
 await check('all_routines_render_paired_assembly_and_C',()=>{
  for(const r of data.records){evaluate("tab='pair'");select(r.id);assert.equal(current(),r.id);assert(e('asm-code'));assert(e('c-code'));assert(e('main').textContent.includes(r.c_function));assert.equal(e('asm-code').querySelectorAll('[data-pc]').length,r.instruction_addresses.length,r.id+' instruction rows');assert.equal(e('c-code').querySelectorAll('[data-c-line]').length,r.c_definition.text.split('\n').length);}
  return {routines:data.records.length};
 });
 await check('search_by_function_alias_title_instruction_and_entry',()=>{
  e('module').value='';
  const targets=[defaultRecord,data.records.find(r=>r.aliases.length),data.records.find(r=>/DIVU/i.test(r.assembly_text)),data.records.find(r=>r.entries.includes(0x33002))].filter(Boolean);
  let total=0;
  for(const r of targets){for(const q of [r.c_function,r.aliases[0],r.title!==r.c_function?r.title:null,r.entries[0]!==undefined?'0x'+r.entries[0].toString(16):null].filter(Boolean)){e('search').value=' '+q.toUpperCase()+' ';e('search').dispatch('input');assert(shown().includes(r.id),r.id+' query '+q);total++;}}
  e('search').value='DIVU';e('search').dispatch('input');assert(shown().length>0);for(const id of shown())assert(/DIVU/i.test(data.records.find(r=>r.id===id).assembly_text+' '+data.records.find(r=>r.id===id).c_definition.text+' '+data.records.find(r=>r.id===id).notes));
  e('search').value='__no_existing_routine_987xyz__';e('search').dispatch('input');assert.equal(shown().length,0);assert(e('list').textContent.includes('Geen routine gevonden'));
  e('search').value='';e('search').dispatch('input');return {queries:total+2};
 });
 await check('module_filter_and_combined_query',()=>{
  for(const module of new Set(data.records.map(r=>r.module))){e('module').value=module;e('module').dispatch('change');assert.deepEqual(shown(),data.records.filter(r=>r.module===module).map(r=>r.id));}
  e('module').value=defaultRecord.module;e('module').dispatch('change');e('search').value=defaultRecord.c_function;e('search').dispatch('input');assert(shown().includes(defaultRecord.id));for(const id of shown())assert.equal(data.records.find(r=>r.id===id).module,defaultRecord.module);
  e('module').value='';e('search').value='';e('module').dispatch('change');return {modules:new Set(data.records.map(r=>r.module)).size};
 });
 await check('list_click_bubbles_from_label_and_updates_hash',()=>{
  const button=e('list').querySelectorAll('[data-id]').find(n=>n.dataset.id!==current());assert(button);const label=button.querySelector('b');label.click();assert.equal(current(),button.dataset.id);assert.equal(location.hash,'#'+encodeURIComponent(button.dataset.id));assert(e('list').querySelectorAll('[data-id]').find(n=>n.dataset.id===current()).classList.contains('active'));
 });
 await check('address_click_highlights_current_instruction',()=>{
  evaluate("tab='pair'");select(defaultRecord.id);const pc=defaultRecord.instruction_addresses[1];const node=click('data-address',pc);assert(node);
  const hit=e('asm-code').querySelectorAll('[data-pc]').find(n=>Number(n.dataset.pc)===pc);assert(hit?.classList.contains('hit'));assert(hit.scrolled>0);assert.equal(location.hash,'#'+encodeURIComponent(defaultRecord.id)+'@'+pc.toString(16));assert(e('c-code').textContent.includes(defaultRecord.c_function));
 });
 await check('cross_routine_address_to_assembly_and_C',()=>{
  select(defaultRecord.id);const destination=data.records.find(r=>r.entries.some(pc=>!defaultRecord.instruction_addresses.includes(pc))&&r.instruction_addresses.length);assert(destination);const pc=destination.entries.find(pc=>destination.instruction_addresses.includes(pc));assert.notEqual(pc,undefined);
  evaluate('gotoAddress('+pc+')');assert.notEqual(current(),defaultRecord.id);const actual=data.records.find(r=>r.id===current());assert(actual.instruction_addresses.includes(pc));assert(e('c-code').textContent.includes(actual.c_function));assert(e('asm-code').querySelectorAll('[data-pc]').some(n=>Number(n.dataset.pc)===pc&&n.classList.contains('hit')));
 });
 await check('ROM_table_address_navigation_and_table_bytes',()=>{
  const owner=data.records.find(r=>r.tables.length),t=owner.tables[0],pc=t.start+Math.min(1,t.byte_count-1);evaluate('gotoAddress('+pc+')');assert.equal(evaluate('tab'),'tables');assert(e('status').textContent.includes('ROM-datablok'));assert(e('main').textContent.includes(t.sha256));
  let total=0;for(const r of data.records.filter(r=>r.tables.length)){select(r.id);tab('tables');const cards=e('main').querySelectorAll('.table-card');assert.equal(cards.length,r.tables.length);for(let i=0;i<cards.length;i++){assert(cards[i].textContent.includes(r.tables[i].meaning));assert(cards[i].textContent.includes(r.tables[i].sha256));assert(cards[i].querySelector('pre').textContent.includes(r.tables[i].listing||'exacte datawoorden'));total++;}}
  return {tables:total};
 });
 await check('unmapped_address_keeps_current_record_and_explains_boundary',()=>{
  const before=current();evaluate('gotoAddress(0x1000000)');assert.equal(current(),before);assert(e('status').textContent.includes('geen instructie- of tabelkoppeling'));
 });
 await check('source_tab_displays_complete_module_and_helpers',()=>{
  let total=0;for(const r of data.records){select(r.id);tab('source');const lines=e('c-code').querySelectorAll('[data-c-line]');assert.equal(lines.length,data.sources[r.c_source].split('\n').length,r.id+' full source lines');assert(e('c-code').textContent.includes(r.c_function));total++;}return {routines:total};
 });
 await check('evidence_tab_displays_full_report_and_explicit_scope',()=>{
  let withReport=0,without=0,groupCounts=0;
  for(const r of data.records){select(r.id);tab('evidence');if(r.validation_report&&data.validation_reports[r.validation_report]){const receipt=data.validation_reports[r.validation_report];assert(e('main').textContent.includes(receipt.sha256));assert(e('main').querySelectorAll('pre').some(p=>p.textContent===JSON.stringify(receipt.report,null,2)),r.id+' complete receipt');
   for(const group of r.validation_groups){
    const row=e('main').querySelectorAll('tr').find(row=>row.querySelectorAll('td')[0]?.textContent===group);assert(row,r.id+' evidence group '+group);
    const source=['original_instruction_cases','groups','case_counts','counts','cases_passed'].map(key=>receipt.report[key]).find(value=>value&&typeof value==='object'&&Object.hasOwn(value,group));
    const expected=source?Number(source[group]).toLocaleString('nl-NL'):'Zie volledig rapport';assert.equal(row.querySelectorAll('td')[1].textContent,expected,r.id+' evidence group count '+group);if(source)groupCounts++;
   }
   withReport++;}else{assert(e('main').textContent.includes('Geen afzonderlijk uitvoeringsrapport'));without++;}}
  assert(groupCounts>0,'No report group counts exercised');return {with_report:withReport,host_records_without_report:without,group_counts:groupCounts};
 });
 await check('block_links_highlight_real_assembly_and_C_lines',()=>{
  const linked=data.records.filter(r=>r.block_links?.length);assert(linked.length>0,'No block links exported yet');let total=0;
  for(const r of linked){evaluate("tab='pair'");select(r.id);for(let i=0;i<r.block_links.length;i++){const block=r.block_links[i];click('data-step',i);assert(e('status').textContent.includes(block.explanation));assert(e('asm-code').querySelectorAll('[data-pc]').some(n=>n.classList.contains('hit')),r.id+' ASM block '+i);assert(e('c-code').querySelectorAll('[data-c-line]').some(n=>n.classList.contains('hit')),r.id+' C block '+i);total++;}}return {blocks:total};
 });
 await check('hash_navigation_and_unknown_hash_fallback',()=>{
  const target=data.records.find(r=>r.id!==defaultRecord.id&&r.instruction_addresses.length);evaluate("tab='tables'");select(defaultRecord.id);
  const pc=target.instruction_addresses[0];location.hash='#'+encodeURIComponent(target.id)+'@'+pc.toString(16);for(const fn of windowListeners.hashchange||[])fn();assert.equal(current(),target.id);assert.equal(evaluate('tab'),'pair','An address deep link must expose the assembly/C pair even after a table tab');assert(e('asm-code').querySelectorAll('[data-pc]').some(n=>Number(n.dataset.pc)===pc&&n.classList.contains('hit')));
  location.hash='#unknown-record';for(const fn of windowListeners.hashchange||[])fn();assert.equal(current(),defaultRecord.id);
 });
 await check('download_exact_ASM_C_map_and_validation_report',async()=>{
  let total=0;const types=['asm','c','map','report'];
  for(const r of data.records){select(r.id);tab('evidence');for(const type of types){if(type==='report'&&(!r.validation_report||!data.validation_reports[r.validation_report]))continue;
   const prior=document.downloads.length;click('data-download',type);assert.equal(document.downloads.length,prior+1);const download=document.downloads.at(-1),blob=objects.get(download.url);assert(blob instanceof Blob);const text=await blob.text();
   if(type==='asm'){assert.equal(download.name,path.basename(r.assembly_file));assert.equal(text,r.assembly_text);}
   if(type==='c'){assert.equal(download.name,path.basename(r.c_source));assert.equal(text,data.sources[r.c_source]);}
   if(type==='report'){assert.equal(download.name,'validation.json');assert.deepEqual(JSON.parse(text),data.validation_reports[r.validation_report].report);}
   if(type==='map'){const map=JSON.parse(text);assert.equal(download.name,'routine-map.json');assert.equal(map.id,r.id);assert.equal(map.c_source_sha256,r.c_source_sha256);assert(!Object.hasOwn(map,'assembly_text'));assert(!Object.hasOwn(map,'c_definition'));}
   const timer=timers.shift();assert(timer&&timer.delay===2000);timer.fn();assert(!objects.has(download.url));assert(revoked.includes(download.url));total++;
  }}return {downloads:total};
 });
 await check('embedded_validation_reports_match_current_files',()=>{
  const stale=[];for(const [p,receipt] of Object.entries(data.validation_reports)){const raw=fs.readFileSync(path.join(root,p));if(receipt.sha256!==sha(raw))stale.push(p);assert.deepEqual(receipt.report,JSON.parse(raw),p+' embedded receipt differs');}assert.deepEqual(stale,[]);return {reports:Object.keys(data.validation_reports).length};
 });
 const result={passed:issues.length===0,browser_engine_executed:false,method:'Actual standalone inline JavaScript in Node VM, parsed generated HTML nodes, bubbling click/input/change/hash events, Blob download content and URL lifecycle checks.',
  generated_html:htmlPath,generated_html_sha256:sha(html),viewer_template_sha256:sha(template),validator_sha256:sha(fs.readFileSync(__filename)),
  record_count:data.records.length,instruction_count:data.disassembler_receipt.instruction_count,checks,failed_check_count:issues.length,
  source_hash_audit:{file:'source-hash-audit.json',passed:audit.passed,report_counts:audit.report_counts,all_recorded_source_hashes_current:audit.all_recorded_source_hashes_current,all_reports_have_source_hashes:audit.all_reports_have_source_hashes},
  limitations:['No browser engine, browser CSS/layout, real browser download persistence or browser-specific compatibility test was performed.','The small DOM adapter implements only APIs exercised by this viewer; it is not a general DOM conformance suite.','This verifies viewer behavior and version evidence, not the completeness of recovered game logic or exact CPU timings.']};
 fs.writeFileSync(path.join(outDir,'viewer-validation.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({passed:result.passed,record_count:result.record_count,instruction_count:result.instruction_count,failed_checks:issues.map(i=>({name:i.name,error:i.error.split('\n').slice(0,4).join('\n')})),source_hash_audit:result.source_hash_audit},null,2));
 if(!result.passed)process.exitCode=1;
}
if(auditOnly){const audit=auditSources();console.log(JSON.stringify({passed:audit.passed,report_counts:audit.report_counts,stale:audit.reports.filter(r=>r.status==='stale').map(r=>({report:r.report,sources:r.checked_sources.filter(s=>s.status!=='match').map(s=>s.source)})),unrecorded:audit.reports.filter(r=>r.status==='unrecorded').map(r=>r.report)},null,2));if(!audit.passed)process.exitCode=1;}
else validate().catch(error=>{console.error(error);process.exitCode=1;});
