/* Targeted current compact-viewer check, with no raw historical-report audit.
 * Reuse only the existing DOM adapter definitions; never execute its legacy
 * validation runner or overwrite the historical M16 assembly directory.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),base='build/pwrgoal/rebuilt-assembly/';
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const helperPath='scripts/validate_assembly_viewer.cjs',helper=read(helperPath);
const begin=helper.indexOf('const decode=s=>'),end=helper.indexOf('const inlineScript=');
assert(begin>=0&&end>begin,'Existing DOM adapter boundaries changed');
const helperContext=vm.createContext({assert});
vm.runInContext(helper.slice(begin,end)+'\nglobalThis.ViewerDocument=Document;',helperContext);
const document=new helperContext.ViewerDocument();
const html=read(base+'index.html'),template=read('tools/assembly_viewer.html');
const dataset=html.match(/<script id="dataset" type="application\/json">([^]*?)<\/script>/)?.[1];
assert(dataset,'Missing compact dataset');
const data=JSON.parse(dataset),ledger=JSON.parse(read('evidence/index.json'));
const inline=s=>[...s.matchAll(/<script(?:\s[^>]*)?>([^]*?)<\/script>/g)]
 .find(m=>!m[0].startsWith('<script id="dataset"'))?.[1];
for(const [tag,id] of [['script','dataset'],['div','stats'],['input','search'],['select','module'],['div','results'],['nav','list'],['main','main']]){
 const element=document.createElement(tag);element.id=id;document.body.appendChild(element);
}
const initial=document.createElement('option');initial.value='';document.getElementById('module').appendChild(initial);
document.getElementById('dataset').textContent=dataset;
const location={hash:''},objects=new Map(),timers=[];let serial=0;
const context=vm.createContext({document,location,console,Blob,
 history:{replaceState(_state,_title,hash){location.hash=hash;}},
 URL:{createObjectURL(blob){const url='blob:compact-check/'+ ++serial;objects.set(url,blob);return url;},revokeObjectURL(url){objects.delete(url);}},
 setTimeout(fn){timers.push(fn);return timers.length;},window:{addEventListener(){}}});
const evaluate=code=>vm.runInContext(code,context,{timeout:10000});
const e=id=>document.getElementById(id);
const click=(attribute,value)=>{
 const element=e('main').querySelectorAll('['+attribute+']').find(x=>x.getAttribute(attribute)===String(value));
 assert(element,attribute+'='+value);element.click();
};
const checks=[];
async function check(name,run){const detail=await run();checks.push({name,passed:true,...detail});}
const select=(record,tab='pair')=>evaluate('tab='+JSON.stringify(tab)+';select('+JSON.stringify(record.id)+')');
const codePane=(record,symbol=record.c_function)=>{
 const definition=symbol===record.c_function?record.c_definition:record.alias_definitions[symbol];
 assert(definition,record.id+' missing C definition '+symbol);
 const pane=e('c-code');assert(pane,record.id+' missing paired C pane');
 const lines=Array.from(pane.querySelectorAll('[data-c-line]'));
 const expected=definition.text.split('\n');
 assert.equal(lines.length,expected.length,record.id+' complete C pane for '+symbol);
 assert.equal(definition.end_line,definition.start_line+expected.length-1);
 assert.equal(expected.join('\n'),read(record.c_source).split('\n').slice(definition.start_line-1,definition.end_line).join('\n'));
 for(let i=0;i<lines.length;i++){
  assert.equal(Number(lines[i].dataset.cLine),definition.start_line+i);
  const number=lines[i].querySelector('.ln');assert(number);
  assert.equal(lines[i].textContent.slice(number.textContent.length),expected[i],record.id+' exact '+symbol+' line '+(definition.start_line+i));
 }
 assert(pane.parentElement.querySelector('.pane-title').textContent.includes(symbol+' · regels '+definition.start_line+'–'+definition.end_line));
 return definition;
};
const bindingStatus=report=>{
 const binding=report.current_source_binding_status;
 const totals={matched:0,changed:0,missing:0};
 for(const item of binding.details){
  assert(Object.hasOwn(totals,item.status));totals[item.status]++;
  const filename=path.join(root,item.source),exists=fs.existsSync(filename);
  const actual=exists?sha(fs.readFileSync(filename)):null;
  assert.equal(item.current_sha256,actual,'Stale binding audit '+item.source);
  assert.equal(item.status,!exists?'missing':actual===item.recorded_sha256?'matched':'changed');
 }
 for(const key of Object.keys(totals))assert.equal(binding[key],totals[key]);
 return binding;
};

async function main(){
 await check('actual_inline_script_and_current_index_identity',()=>{
  assert.equal(inline(html),inline(template));
  assert.equal(data.execution_evidence_mode,'historical_attestations');
  assert.equal(data.evidence_index.sha256,sha(read('evidence/index.json')));
  evaluate(inline(html));
  return {records:data.records.length};
 });
 await check('all_embedded_attestations_retain_exact_original_identities',()=>{
  const entries=new Map(ledger.reports.map(r=>[r.original_report.path,r]));
  for(const [name,item] of Object.entries(data.validation_reports)){
   assert(entries.has(name));assert.equal(item.original_report_sha256,entries.get(name).original_report.sha256);
   assert.equal(item.report.evidence_kind,'historical_attestation');
   assert.equal(item.report.original_execution_repeated,false);
  }
  for(const [name,text] of Object.entries(data.sources))assert.equal(text,read(name),'Stale embedded source '+name);
  return {attestations:Object.keys(data.validation_reports).length,sources:Object.keys(data.sources).length};
 });
 const scorer=data.records.find(r=>r.id==='scorer_fe08.powergoal_goal_actor_tick');assert(scorer);
 const near=data.records.filter(r=>r.module==='near_action');assert.equal(near.length,5);
 const foul=data.records.filter(r=>r.module==='foul');assert.equal(foul.length,4);
 const keeper=data.records.filter(r=>r.module==='keeper_ready_jump');assert.equal(keeper.length,2);
 const targets=[...foul,...keeper],modules={foul:2873,keeper_ready_jump:2350};
 await check('M19_search_and_exact_primary_C_pairs',()=>{
  let instructions=0;
  for(const record of targets){
   e('module').value=record.module;e('module').dispatch('change');
   e('search').value=record.entries.length?'0x'+record.entries[0].toString(16):record.c_function;
   e('search').dispatch('input');
   assert(e('list').querySelectorAll('[data-id]').some(x=>x.dataset.id===record.id),'Missing M19 search result '+record.id);
   select(record);codePane(record);assert(e('asm-code'));
   assert.equal(e('asm-code').querySelectorAll('[data-pc]').length,record.instruction_addresses.length);
   instructions+=record.instruction_addresses.length;
  }
  e('search').value='';e('module').value='';e('search').dispatch('input');
  return {records:targets.length,record_instruction_references:instructions};
 });
 const blockTotals={foul:0,keeper_ready_jump:0},aliasTargets=[];
 await check('M19_all_55_block_links_select_exact_ASM_and_primary_or_alias_C',()=>{
  for(const record of targets){
   select(record);
   for(let i=0;i<record.block_links.length;i++){
    const block=record.block_links[i],symbol=block.c_function||record.c_function;
    click('data-step',i);
    const definition=codePane(record,symbol);
    const expectedASM=record.instruction_addresses.filter(pc=>block.ranges.some(([a,b])=>pc>=a&&pc<b));
    const actualASM=Array.from(e('asm-code').querySelectorAll('[data-pc]')).filter(x=>x.classList.contains('hit')).map(x=>Number(x.dataset.pc));
    assert(expectedASM.length>0,record.id+' empty original block '+i);
    assert.deepEqual(actualASM,expectedASM,record.id+' exact ASM highlight '+i);
    assert(block.c_start_line>=definition.start_line&&block.c_end_line<=definition.end_line);
    const actualC=Array.from(e('c-code').querySelectorAll('[data-c-line]')).filter(x=>x.classList.contains('hit')).map(x=>Number(x.dataset.cLine));
    const expectedC=Array.from({length:block.c_end_line-block.c_start_line+1},(_,n)=>block.c_start_line+n);
    assert.deepEqual(actualC,expectedC,record.id+' exact C highlight '+i);
    assert.equal(e('status').textContent,block.explanation);
    if(symbol!==record.c_function)aliasTargets.push({record:record.id,block:i,symbol});
    blockTotals[record.module]++;
   }
  }
  assert.deepEqual(blockTotals,{foul:28,keeper_ready_jump:27});
  assert.equal(aliasTargets.length,6);
  assert.deepEqual([...new Set(aliasTargets.map(x=>x.symbol))].sort(),['animation','contact','distances','effect','nearest','select_three']);
  return {blocks:55,by_module:blockTotals,alias_blocks:aliasTargets};
 });
 await check('M19_alias_pane_returns_to_primary_definition_on_block_or_record_selection',()=>{
  for(const target of aliasTargets){
   const record=targets.find(r=>r.id===target.record);select(record);click('data-step',target.block);
   codePane(record,target.symbol);
   const primary=record.block_links.findIndex(b=>(b.c_function||record.c_function)===record.c_function);
   assert(primary>=0);click('data-step',primary);codePane(record);
   click('data-step',target.block);codePane(record,target.symbol);select(record);codePane(record);
   assert.equal(e('c-code').querySelectorAll('.hit').length,0,'A fresh selection retained an alias highlight');
  }
  return {alias_to_primary_transitions:aliasTargets.length,record_selection_resets:aliasTargets.length};
 });
 await check('M19_effect_dispatch_height_and_animation_words_navigate_as_data',()=>{
  const foulTick=foul.find(r=>r.c_function==='powergoal_foul_tick'),keeperContinue=keeper.find(r=>r.c_function==='powergoal_keeper_continue');
  const tableCases=[[foulTick,0x52e4],[foulTick,0x555c],[foulTick,0x5590],
   [keeperContinue,0x227dc],[keeperContinue,0x227e6],[keeperContinue,0x22816],
   [keeperContinue,0x21f34],[keeperContinue,0x226f2]];
  const destinations=[];
  for(const [record,address] of tableCases){
   // A shared ROM address can have several bounded table owners. Verify the
   // current record's own table first, then the viewer's real first-owner
   // navigation rule, including the selected owner's actual range/hash.
   const ownTable=record.tables.find(t=>t.start===address);assert(ownTable);
   select(record,'tables');assert(e('main').textContent.includes(ownTable.sha256));
   select(record);evaluate('gotoAddress('+address+')');assert.equal(evaluate('tab'),'tables');
   assert(e('status').textContent.includes('ROM-datablok'));
   const owner=data.records.find(r=>r.tables.some(t=>address>=t.start&&address<t.end_exclusive));assert(owner);
   const table=owner.tables.find(t=>address>=t.start&&address<t.end_exclusive);
   assert.equal(evaluate('current.id'),owner.id);
   assert(e('main').textContent.includes(table.sha256));
   destinations.push({address:'0x'+address.toString(16),selected_record:record.id,table_owner:owner.id,start:table.start,end_exclusive:table.end_exclusive,sha256:table.sha256});
  }
  return {destinations};
 });
 await check('M19_current_source_bindings_and_recorded_2873_2350_group_counts',()=>{
  const reports=new Map();let rows=0;
  for(const record of targets){
   select(record,'evidence');const item=data.validation_reports[record.validation_report];assert(item);
   const binding=bindingStatus(item.report),counts=item.report.counts;
   assert(binding.matched>0);assert.equal(binding.changed,0,record.id+' changed current M19 source');assert.equal(binding.missing,0);
   assert.equal(counts.original_instruction_cases,modules[record.module]);
   assert.equal(item.original_report_sha256,sha(read(record.validation_report)),'Current M19 report identity differs');
   const groups=counts.original_instruction_case_groups||counts.groups;
   assert.equal(Object.values(groups).reduce((a,b)=>a+Number(b),0),modules[record.module]);
   for(const group of record.validation_groups){
    assert(Object.hasOwn(groups,group),record.id+' missing numerical group '+group);
    const row=e('main').querySelectorAll('tr').find(r=>r.querySelectorAll('td')[0]?.textContent===group);
    assert(row);assert.equal(row.querySelectorAll('td')[1].textContent,Number(groups[group]).toLocaleString('nl-NL'));rows++;
   }
   assert(e('main').textContent.includes(item.original_report_sha256));
   assert(e('main').querySelectorAll('pre').some(p=>p.textContent===JSON.stringify(item.report,null,2)));
   reports.set(record.validation_report,{module:record.module,cases:modules[record.module],matched_sources:binding.matched});
  }
  assert.equal(reports.size,2);
  const foulReport=JSON.parse(read(foul.find(r=>r.c_function==='powergoal_foul_tick').validation_report));
  assert.equal(foulReport.cases,2873);assert.equal(foulReport.natural_mame.intervals,313);
  assert.equal(Object.values(foulReport.groups).reduce((a,b)=>a+Number(b),0)-foulReport.natural_mame.intervals,2560);
  assert.equal(foulReport.independent_mame.intervals,16,'Independent corroboration does not add cases');
  return {reports:Object.fromEntries(reports),displayed_group_rows:rows};
 });
 await check('M18_recorded_8295_8858_groups_keep_current_historical_source_status',()=>{
  const recorded={scorer_fe08:8295,near_action:8858},reports=new Map();let rows=0;
  for(const record of [scorer,...near]){
   select(record,'evidence');const item=data.validation_reports[record.validation_report];assert(item);
   const binding=bindingStatus(item.report),counts=item.report.counts,groups=counts.original_instruction_case_groups||counts.groups;
   assert.equal(counts.original_instruction_cases,recorded[record.module]);
   assert.equal(Object.values(groups).reduce((a,b)=>a+Number(b),0),recorded[record.module]);
   assert.equal(binding.missing,0);assert.equal(item.report.original_execution_repeated,false);
   if(fs.existsSync(path.join(root,record.validation_report)))assert.equal(item.original_report_sha256,sha(read(record.validation_report)));
   for(const group of record.validation_groups){
    assert(Object.hasOwn(groups,group),record.id+' missing historical group '+group);
    const row=e('main').querySelectorAll('tr').find(r=>r.querySelectorAll('td')[0]?.textContent===group);assert(row);
    assert.equal(row.querySelectorAll('td')[1].textContent,Number(groups[group]).toLocaleString('nl-NL'));rows++;
   }
   if(binding.changed){
    assert(e('main').textContent.includes(binding.changed+' gewijzigd'));
    assert(e('main').textContent.includes('geen herhaalde uitvoeringstest'));
   }
   assert(e('main').textContent.includes(item.original_report_sha256));
   reports.set(record.validation_report,{module:record.module,cases:recorded[record.module],matched_sources:binding.matched,changed_sources:binding.details.filter(x=>x.status==='changed').map(x=>x.source)});
  }
  const scorerCounts=data.validation_reports[scorer.validation_report].report.counts;
  assert.equal(scorerCounts.original_instruction_oracle_cases,7787);assert.equal(scorerCounts.natural_MAME_cases,508);
  assert.equal(scorerCounts.original_instruction_oracle_cases+scorerCounts.natural_MAME_cases,8295);
  return {reports:Object.fromEntries(reports),displayed_group_rows:rows,source_changes_checked_from_actual_bytes:true};
 });
 await check('attestation_download_does_not_impersonate_original_report',async()=>{
  const selected=[foul.find(r=>r.c_function==='powergoal_foul_tick'),keeper.find(r=>r.c_function==='powergoal_keeper_continue'),scorer];
  for(const record of selected){
   select(record,'evidence');click('data-download','report');const download=document.downloads.at(-1);
   assert.equal(download.name,'historical-attestation.json');
   const text=await objects.get(download.url).text(),saved=JSON.parse(text);
   assert.equal(saved.evidence_kind,'historical_attestation');assert.equal(saved.original_execution_repeated,false);
   assert.equal(saved.original_report.sha256,data.validation_reports[record.validation_report].original_report_sha256);
   timers.shift()();assert(!objects.has(download.url));
  }
  return {downloads:selected.length,filename:'historical-attestation.json'};
 });
 await check('M17_recorded_8320_cases_keep_explicit_changed_goal_C_header_bindings',()=>{
  const record=data.records.find(r=>r.id==='scorer_variants.powergoal_goal_actor_tick');assert(record);
  const proof=data.validation_reports[record.validation_report],binding=bindingStatus(proof.report);
  assert.equal(proof.report.counts.original_instruction_cases,8320);
  assert.equal(proof.report.original_execution_repeated,false);assert.equal(binding.missing,0);
  assert(binding.changed>=2);
  const changed=binding.details.filter(x=>x.status==='changed');
  const changedNames=changed.map(x=>x.source);
  for(const source of ['logic/recovered_goal_actor.c','logic/recovered_goal_actor.h'])assert(changedNames.includes(source));
  for(const item of changed)assert.notEqual(item.recorded_sha256,item.current_sha256);
  select(record,'evidence');
  assert(e('main').textContent.includes(binding.changed+' gewijzigd'));
  assert(e('main').textContent.includes('geen herhaalde uitvoeringstest'));
  assert(e('main').textContent.includes(proof.original_report_sha256));
  return {recorded_instruction_cases:8320,changed_bindings:binding.changed,changed_sources:changed.map(x=>x.source)};
 });
 await check('changed_historical_goal_source_remains_visibly_changed',()=>{
  const old=data.records.find(r=>r.id==='goal_actor.powergoal_goal_actor_tick');
  const proof=data.validation_reports[old.validation_report];
  assert(proof.report.current_source_binding_status.changed>0);
  evaluate('select('+JSON.stringify(old.id)+')');click('data-tab','evidence');
  assert(e('main').textContent.includes('gewijzigd'));
  assert(e('main').textContent.includes('geen herhaalde uitvoeringstest'));
  return {changed_bindings:proof.report.current_source_binding_status.changed};
 });
 const result={passed:true,kind:'targeted_compact_M19_assembly_viewer_check',browser_engine_executed:false,
  generated_html:base+'index.html',generated_html_sha256:sha(html),evidence_index_sha256:sha(read('evidence/index.json')),
  source_sha256:Object.fromEntries(['scripts/check_compact_assembly_viewer.cjs',helperPath,'tools/assembly_viewer.html'].map(p=>[p,sha(read(p))])),
  checks,original_instruction_cases_added:0,original_execution_suites_rerun:false,
  method:'Actual standalone JavaScript in the existing limited DOM/event VM; M19 foul/keeper searches, all55 exact ASM/C block highlights, alias-to-primary pane transitions, numerical groups, current source hashes, and dynamically verified historical M18/M17 source changes/downloads.',
  limitations:['No browser-engine/CSS/layout test.','No original-machine execution or omitted full raw-report audit.']};
 fs.writeFileSync(path.join(root,base+'viewer-validation.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({passed:result.passed,checks:checks.length,records:data.records.length,M19_block_links:blockTotals,alias_blocks:aliasTargets.length},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
