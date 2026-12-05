/* Focused rendering of source-bound M19 snapshots through the actual client.
 * Real PNG decoding and canvas; a small DOM harness, not a browser engine.
 * Networking/animation startup is suppressed explicitly, not reimplemented.
 */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),out=path.join(root,'build/pwrgoal/m19-host/client-images');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const read=p=>fs.readFileSync(path.join(root,p)),json=p=>JSON.parse(read(p));
const sourceNames=['preview/index.html','scripts/validate_m19_client.cjs'];
const source_hashes=Object.fromEntries(sourceNames.map(p=>[p,sha(read(p))]));
const html=read('preview/index.html').toString(),match=html.match(/<script>([\s\S]*)<\/script>/);
assert.ok(match);const client=match[1];assert.ok(client.endsWith('pitch();init().catch(fail);\n'));
const canvas=createCanvas(1120,650),ctx=canvas.getContext('2d'),draw=ctx.drawImage.bind(ctx);
let calls=[],audio=[],checks=0;const loaded=new Map(),elements={},decodePromises=[];
ctx.drawImage=(image,...args)=>{calls.push({asset:image.assetPath,args});return draw(image,...args)};
const check=(ok,message)=>{checks++;assert.ok(ok,message)};
const element=id=>elements[id]??={textContent:'',className:'',value:'team',dataset:{},addEventListener(){}};
const manifests={walk:json('build/pwrgoal/walk-animations/atlases/atlases.json'),
    keeper:json('build/pwrgoal/keeper-animations/atlases/atlases.json'),
    match:json('build/pwrgoal/match-animations/atlases/atlases.json'),
    ai:json('build/pwrgoal/ai-animations/atlases/atlases.json')};
manifests.walk.ball.file=manifests.walk.ball.atlas||manifests.walk.ball.file;
const imageCache=new Proxy({}, {get(target,key){
    if(typeof key!=='string')return target[key];
    if(!loaded.has(key)){
        const [family,...parts]=key.split('/');check(Object.hasOwn(manifests,family),'Unknown atlas family');
        const rel=`build/pwrgoal/${family}-animations/atlases/${parts.join('/')}`;
        check(!parts.includes('..'),'Unsafe atlas path');const image=new Image();image.assetPath=rel;
        decodePromises.push(new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject}));
        image.src=read(rel);loaded.set(key,image);
    }return loaded.get(key);
}});
const audioMap={};for(const w of json('build/pwrgoal/audio/audio-assets.json').waveforms)
    for(const id of w.controlled_sound_ids)audioMap[id]??='/build/pwrgoal/audio/'+w.preview;
class AudioAudition {constructor(url){this.url=url}async play(){
    const bytes=read(this.url.slice(1));check(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WAVE','Missing validWAV');audio.push(this.url);
}}
const context=vm.createContext({console,Image,Audio:AudioAudition,performance:{now:()=>0},
    requestAnimationFrame(){throw Error('Animation startup is outside this focused renderingcheck')},
    window:{addEventListener(){}},document:{querySelector:q=>q==='#field'?canvas:element(q.slice(1)),querySelectorAll:()=>[],addEventListener(){}},
    fetch(){throw Error('Networking is outside this source-bound snapshot renderingcheck')},
    injectedManifests:manifests,injectedImages:imageCache,injectedAudio:audioMap});
vm.runInContext(client.slice(0,-'pitch();init().catch(fail);\n'.length),context);
vm.runInContext('manifest=injectedManifests.walk;keeperManifest=injectedManifests.keeper;matchManifest=injectedManifests.match;aiManifest=injectedManifests.ai;images=injectedImages;audioMap=injectedAudio;',context);
function lookup(id,word){
    if(word===6&&manifests.walk.graphics[id])return ['walk',manifests.walk.graphics[id]];
    for(const family of ['keeper','match','ai']){const g=manifests[family].render_variants[word]?.graphics[id];if(g)return [family,g]}
    throw Error(`Missing graphic ${id}/${word}`);
}
function expected(id,word,pos,dx=0,dy=0){
    const [family,g]=lookup(id,word);return {asset:`build/pwrgoal/${family}-animations/atlases/${g.atlas}`,
        args:[...g.rect,Math.round(560-pos.x*.067-dx-g.anchor[0]),Math.round(326-(pos.y-4096)*.067-(pos.height||0)*.09-dy-g.anchor[1]),g.rect[2],g.rect[3]]};
}
function exact(target,label){const index=calls.findIndex(c=>c.asset===target.asset&&JSON.stringify(c.args)===JSON.stringify(target.args));check(index>=0,label);return index}
const samples=['neutral-first-new-interval','held8-first-new-interval','held8-height-432',
    'held8-height-14','held8-height-0','held8-before-next-attempt'];
const expectations={
    'neutral-first-new-interval':{tick:6836,address:0x412ec8,height:0,shadow:false,overlay:false,sounds:[0x6c,3,0x87]},
    'held8-first-new-interval':{tick:12571,address:0x412dc8,height:69,shadow:true,overlay:false,sounds:[0x6e]},
    'held8-height-432':{tick:12582,address:0x412dc8,height:432,shadow:true,overlay:true,sounds:[]},
    'held8-height-14':{tick:12595,address:0x412dc8,height:14,shadow:true,overlay:true,sounds:[0x74]},
    'held8-height-0':{tick:12596,address:0x412dc8,height:0,shadow:false,overlay:true,sounds:[]},
    'held8-before-next-attempt':{tick:13131,address:0x412dc8,height:0,shadow:false,overlay:false,sounds:[0x67]}
};
async function main(){
fs.mkdirSync(out,{recursive:true});const frames=[],input_sha256={},audioChecks=[];
for(const name of samples){
    const rel=`captures/native-m19-boundaries/${name}-snapshot.json`,ramRel=`captures/native-m19-boundaries/${name}-workram.bin`;
    input_sha256[rel]=sha(read(rel));input_sha256[ramRel]=sha(read(ramRel));const state=json(rel),ram=read(ramRel),want=expectations[name];
    check(state.notice===''&&state.external_entry===0,'Snapshot is a completed supported update');check(state.tick===want.tick,'Unexpected completed-update number');
    context.injectedState=state;calls=[];audio=[];vm.runInContext('state=injectedState;render();',context);await Promise.all(decodePromises);
    calls=[];vm.runInContext('render();sound=true;audition(state.sound_events);sound=false;',context);
    const actor=state.roster.find(a=>a.address===want.address);check(!!actor,'Missing reviewed actor');
    const body=exact(expected(actor.graphic_id,actor.render_word,actor.render),'Exact selected body crop/renderword/native-height/anchor');
    check(actor.render.height===want.height,'Incorrect native world-height metadata');check(actor.height===ram.readInt16BE(want.address-0x400000+10),'Post-update actorheight differs from retained RAM');
    check((actor.overlay_id>=0)===want.overlay,'Overlay presence differs from recorded state');check((actor.shadow.graphic_id>=0)===want.shadow,'Shadow presence differs from recorded state');
    let shadow=-1,overlay=-1;
    if(want.shadow){check(actor.shadow.graphic_id===0x3d5&&actor.shadow.render_word===0&&actor.shadow.render.height===0,'Keeper uses original ground shadow3d5/render0');shadow=exact(expected(actor.shadow.graphic_id,actor.shadow.render_word,actor.shadow.render),'Independent shadow crop/ground-height/anchor');check(shadow<body,'Shadow must precede body')}
    if(want.overlay){check(actor.overlay_word===0,'Held-ball overlay renderword0');overlay=exact(expected(actor.overlay_id,actor.overlay_word,actor.overlay_render,actor.overlay_dx,actor.overlay_dy),'Exact held-ball crop/own-offset/anchor');check(overlay<body,'Overlay must precede body');if(want.shadow)check(shadow<overlay,'Shadow must precede overlay')}
    if(name==='held8-height-14'){check(actor.height===0&&actor.render.height===14,'Counter24 draw metadata must survive later grounded RAM write');check(actor.x!==actor.render.x||actor.y!==actor.render.y,'Pre-movement render coordinates must survive later actor movement')}
    if(name==='held8-height-0')check(actor.render.x===actor.x&&actor.render.y===actor.y&&actor.render.height===0,'Next completed interval uses its own ground metadata');
    check(JSON.stringify(state.sound_events)===JSON.stringify(want.sounds),'Sound IDs must come from this actual completed native update');
    check(audio.length===want.sounds.length,'Every reviewed sound resolved to an existing audition');
    for(let i=0;i<want.sounds.length;i++){const sound=want.sounds[i];check(audio[i]===audioMap[sound],'Native sound selected matching original WAV');const wav=audio[i].slice(1);input_sha256[wav]=sha(read(wav));audioChecks.push({sound,source:rel,completed_update:state.tick,attempt_completed:true,audio_request:audio[i],wav_sha256:input_sha256[wav],scope:'Actual recorded native sound request through the shipped audition function; valid RIFF/WAVE, no audible mix proof.'})}
    const file=path.join(out,name+'.png'),png=canvas.toBuffer('image/png');fs.writeFileSync(file,png);
    frames.push({name,tick:state.tick,actor:`0x${want.address.toString(16)}`,body_graphic:actor.graphic_id,body_render_word:actor.render_word,
        post_update_actor_height:actor.height,native_body_render:actor.render,overlay_graphic:actor.overlay_id,overlay_render:actor.overlay_render,
        shadow:actor.shadow,body_request:body,overlay_request:overlay,shadow_request:shadow,sounds:state.sound_events,audio_requests:audio,
        file:path.relative(root,file),sha256:sha(png),draw_requests:calls.length});
}
input_sha256['build/pwrgoal/audio/audio-assets.json']=sha(read('build/pwrgoal/audio/audio-assets.json'));
for(const family of Object.keys(manifests)){const rel=`build/pwrgoal/${family}-animations/atlases/atlases.json`;input_sha256[rel]=sha(read(rel))}
for(const image of loaded.values()){check(image.width>0&&image.height>0,'PNG did not decode');input_sha256[image.assetPath]=sha(read(image.assetPath))}
for(const p of sourceNames)check(source_hashes[p]===sha(read(p)),'Client sources changed during rendering');
const report={passed:true,validation_kind:'targeted_M19_actual_client_snapshot_rendering',original_instruction_cases_added:0,
    source_sha256:source_hashes,input_sha256,checks,frames,audio_checks:audioChecks,loaded_PNG_pages:loaded.size,
    scope:['Actual preview/index.html rendering code and original PNG assets on native canvas.',
        'Exact selected body crop/renderword/native world-height metadata, independent ground shadow and optional held-ball overlay in their actual client submission order.',
        'Post-update actor RAM, previously captured render coordinates and original cached hardware projection are distinct concepts; this validator checks the public native snapshot adapter, not equality to original F3 screen coordinates.',
        '6c/03/87 are now actual requests in complete native update6836; this does not relabel the historical M18 unfinished attempt. Keeper6e/74 and later67 use their own completed update sources.'],
    limits:['DOM harness, not a browser engine or human playthrough.','No HTTP/realtime playback or audible audio/mixer assessment.',
        'Frames are fullfield fixedLOD2 presentation, not original F3 frame equivalence.','FOUL/CARD announcement tilemaps and sequence musicB4/BB are outside this client-render proof.']};
fs.writeFileSync(path.join(root,'build/pwrgoal/m19-host/client-validation.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:true,checks,frames:frames.length,loaded_PNG_pages:loaded.size,original_instruction_cases_added:0},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1});
