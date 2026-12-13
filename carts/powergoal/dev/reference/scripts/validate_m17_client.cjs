/* Focused rendering of source-bound M17 snapshots through the actual client.
 * Real PNG decoding and canvas; a small DOM harness, not a browser engine.
 * Networking/animation startup is suppressed explicitly, not reimplemented.
 */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),out=path.join(root,'build/pwrgoal/m17-host/client-images');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const read=p=>fs.readFileSync(path.join(root,p)),json=p=>JSON.parse(read(p));
const sourceNames=['preview/index.html','scripts/validate_m17_client.cjs'];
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
const samples=['neutral-overlay-begin','neutral-second-cycle','neutral-third-cycle','neutral-shared-walk',
    'held8-body-begin','held8-airborne','held8-height-peak','held8-sound89','held8-landing-sound74','held8-formation'];
async function main(){
fs.mkdirSync(out,{recursive:true});const frames=[],input_sha256={};
for(const name of samples){
    const rel=`captures/native-m17-boundaries/${name}-snapshot.json`;input_sha256[rel]=sha(read(rel));const state=json(rel);
    check(state.notice===''&&state.external_entry===0,'Snapshot reached unsupported action');context.injectedState=state;
    // Image dimensions can be available before native PNG pixels finish
    // decoding. Discover the requested pages, await decoding, then draw the
    // actual evidence frame. A draw-call assertion alone is insufficient.
    calls=[];audio=[];vm.runInContext('state=injectedState;render();',context);
    await Promise.all(decodePromises);
    calls=[];vm.runInContext('render();sound=true;audition(state.sound_events);sound=false;',context);
    const actor=state.roster.find(a=>a.address===0x412ec8);check(!!actor,'Missing scorer');
    const body=exact(expected(actor.graphic_id,actor.render_word,actor.render),'Exact original body crop/height/anchor');
    let overlay=-1,shadow=-1;
    if(actor.overlay_id>=0){overlay=exact(expected(actor.overlay_id,actor.overlay_word,actor.overlay_render,actor.overlay_dx,actor.overlay_dy),'Exact dad4 overlay offset/anchor');check(overlay>body,'Overlay must follow underlyingbody')}
    if(actor.shadow.graphic_id>=0){const s=actor.shadow;check(s.render.height===0,'Shadow must remain atgroundheight');shadow=exact(expected(s.graphic_id,s.render_word,s.render),'Exact independent groundshadow');check(shadow<body,'Groundshadow must precede body')}
    if(name==='held8-height-peak')check(actor.render.height===255&&actor.shadow.render.height===0,'Airborne body/ground separation');
    if(name==='held8-sound89')check(audio.includes(audioMap[0x89]),'Original89 auditionrequest');
    if(name==='held8-landing-sound74')check(audio.includes(audioMap[0x74]),'Original74 auditionrequest');
    const file=path.join(out,name+'.png'),png=canvas.toBuffer('image/png');fs.writeFileSync(file,png);
    frames.push({name,tick:state.tick,actor:'0x412ec8',body_graphic:actor.graphic_id,overlay_graphic:actor.overlay_id,
        body_height:actor.render.height,shadow_graphic:actor.shadow.graphic_id,body_request:body,overlay_request:overlay,
        shadow_request:shadow,sounds:state.sound_events,audio_requests:audio,
        file:path.relative(root,file),sha256:sha(png),draw_requests:calls.length});
}
for(const family of Object.keys(manifests)){const rel=`build/pwrgoal/${family}-animations/atlases/atlases.json`;input_sha256[rel]=sha(read(rel))}
for(const image of loaded.values()){check(image.width>0&&image.height>0,'PNG did not decode');input_sha256[image.assetPath]=sha(read(image.assetPath))}
for(const p of sourceNames)check(source_hashes[p]===sha(read(p)),'Client sources changed duringrendering');
const report={passed:true,validation_kind:'targeted_M17_actual_client_snapshot_rendering',original_instruction_cases_added:0,
    source_hashes,input_sha256,checks,frames,loaded_PNG_pages:loaded.size,
    scope:['Actual preview/index.html rendering code and originalPNG assets on nativecanvas.',
        'Exact scorer crop/word/anchor/height, dad4overlay offset and body/overlay/shadow order.',
        'Source-bound native snapshots; two originalsound audition requests resolve to validWAVs.'],
    limits:['DOMharness, not a browserengine or human playthrough.','No HTTP/realtime playback or audible audio/mixer assessment.',
        'Frames are fullfield fixedLOD2 presentation, not original F3frame equivalence.']};
fs.writeFileSync(path.join(root,'build/pwrgoal/m17-host/client-validation.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({passed:true,checks,frames:frames.length,loaded_PNG_pages:loaded.size,original_instruction_cases_added:0},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1});
