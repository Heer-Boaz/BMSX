/* Exercise the actual browser-client script against the local C HTTP server.
 * Uses a small DOM event harness and @napi-rs/canvas for real image/canvas calls.
 * This is not a test in a browser engine and does not claim browser/audio QA. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {createCanvas, Image} = require('@napi-rs/canvas');

const root = path.resolve(__dirname, '..');
const base = process.argv[2] || 'http://127.0.0.1:8765';
const output = path.join(root, 'build/pwrgoal/native-preview/client-validation.json');
const imageDirectory = process.argv[3] || path.join(root,'build/pwrgoal/native-preview/client-images');
const html = fs.readFileSync(path.join(root, 'preview/index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const canvas = createCanvas(1120,650);
const frameCallbacks = [], windowEvents = {}, documentEvents = {}, elements = {};
let now=0;
const imageLoads = [], audioRequests = [], apiRequests = [];
const drawCalls = [], textCalls = [];
const drawing = canvas.getContext('2d');
const originalDrawImage = drawing.drawImage.bind(drawing);
const originalFillText = drawing.fillText.bind(drawing);
drawing.drawImage=(image,...args)=>{drawCalls.push({asset:image.assetURL,args});return originalDrawImage(image,...args)};
drawing.fillText=(text,...args)=>{textCalls.push(text);return originalFillText(text,...args)};
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const sourceHashes=Object.fromEntries(['Makefile','preview/index.html','preview/native_demo.c','preview/match_host.inc','preview/team_host.inc','preview/team_goal_host.inc','preview/team_camera_host.inc','scripts/play_pilot.py','scripts/validate_preview_client.cjs','scripts/run_preview_client.py',
  ...fs.readdirSync(path.join(root,'logic')).filter(name=>/\.(c|h)$/.test(name)).map(name=>'logic/'+name)]
  .map(file=>[file,hash(fs.readFileSync(path.join(root,file)))]));

function element(id, key) {
  return elements[id] ||= {textContent:'',className:'',value:'',dataset:{key},events:{},
    addEventListener(name,fn){this.events[name]=fn},setPointerCapture(){}};
}
const buttons=['up','down','left','right','kick'].map(key=>element(key,key));
class LocalImage extends Image {
  set src(url) {
    assert.ok(url.startsWith('/build/'));
    const file=path.join(root,url);
    this.assetURL=url;
    imageLoads.push(url);super.src=fs.readFileSync(file);
  }
}
class AudioPreview {
  constructor(url){this.url=url;assert.ok(fs.existsSync(path.join(root,url)))}
  async play(){audioRequests.push(this.url)}
}
const context=vm.createContext({console,Image:LocalImage,Audio:AudioPreview,
  performance:{now:()=>now},requestAnimationFrame:fn=>frameCallbacks.push(fn),
  window:{addEventListener:(name,fn)=>windowEvents[name]=fn},
  document:{querySelector:selector=>selector==='#field'?canvas:element(selector.slice(1)),
    querySelectorAll:selector=>{assert.equal(selector,'[data-key]');return buttons},
    addEventListener:(name,fn)=>documentEvents[name]=fn},
  fetch:async(url,options)=>{apiRequests.push(url);return fetch(new URL(url,base),options)},
});

async function tick(count=1) {
  for(let i=0;i<count;i++) {
    assert.equal(frameCallbacks.length,1);
    now+=17;
    await frameCallbacks.shift()(now);
  }
}
function key(type,code){windowEvents[type]({code,repeat:false,preventDefault(){}})}
const state=()=>JSON.parse(JSON.stringify(vm.runInContext('state',context)));
const reset=async()=>{await element('reset').onclick();assert.equal(state().tick,0)};
async function selectMode(mode){element('mode').value=mode;await element('mode').onchange();assert.equal(state().mode,mode);assert.equal(state().tick,0);assert.equal(state().outcome,'playing');assert.ok(Object.values(vm.runInContext('controls',context)).every(value=>!value))}
async function kick(held){key('keydown','Space');await tick(held);key('keyup','Space');await tick()}
async function until(predicate,maximum=240){for(let frame=0;frame<maximum;frame++){if(predicate(state()))return state();await tick()}throw Error('Timed out waiting for expected state: '+JSON.stringify(state()))}
function renderEvidence(filename){drawCalls.length=0;textCalls.length=0;vm.runInContext('render()',context);fs.mkdirSync(imageDirectory,{recursive:true});const image=canvas.toBuffer('image/png');fs.writeFileSync(path.join(imageDirectory,filename),image);return{file:path.relative(root,path.join(imageDirectory,filename)),sha256:hash(image),draw_calls:JSON.parse(JSON.stringify(drawCalls)),canvas_text:[...textCalls]}}
function exactSprite(evidence,asset,record,position,height=0){
  const expected=[...record.rect,Math.round(560-position.x*.067-record.anchor[0]),Math.round(326-(position.y-4096)*.067-height*.09-record.anchor[1]),record.rect[2],record.rect[3]];
  const index=evidence.draw_calls.findIndex(call=>call.asset===asset && JSON.stringify(call.args)===JSON.stringify(expected));
  assert.ok(index>=0,'Missing exact sprite crop/anchor/projection '+JSON.stringify({asset,graphic:record.graphic_id,expected}));
  return index;
}
function healthy(value){assert.equal(value.notice,'');assert.equal(value.external_entry,0);assert.equal(element('connection').textContent,'Native C · verbonden')}
const keeperBase='/build/pwrgoal/keeper-animations/atlases/';
function keeperEvidence(value,filename){
  const evidence=renderEvidence(filename),atlas=vm.runInContext('keeperManifest',context),keeper=value.keeper;
  const body=atlas.render_variants[String(keeper.render_word)].graphics[String(keeper.graphic_id)];
  const bodyIndex=exactSprite(evidence,keeperBase+body.atlas,body,keeper.render,keeper.render.height);
  let shadowIndex=-1;
  if(keeper.shadow.graphic_id>=0){
    const shadow=atlas.render_variants['0'].graphics[String(keeper.shadow.graphic_id)];
    assert.equal(keeper.shadow.render.height,0);
    shadowIndex=exactSprite(evidence,keeperBase+shadow.atlas,shadow,keeper.shadow.render,0);
    assert.ok(shadowIndex<bodyIndex,'Ground shadow must precede the keeper body');
  }
  if(keeper.overlay_id>=0){
    const overlay=atlas.render_variants['0'].graphics[String(keeper.overlay_id)];
    const overlayIndex=exactSprite(evidence,keeperBase+overlay.atlas,overlay,keeper.render,keeper.render.height);
    assert.ok(overlayIndex<bodyIndex,'Original held-ball/body request order changed');
    if(shadowIndex>=0)assert.ok(shadowIndex<overlayIndex,'Ground shadow must remain behind the held ball');
  }
  const freeBalls=evidence.draw_calls.filter(call=>call.asset.endsWith('/ball.png')).length;
  assert.equal(freeBalls,keeper.possessed && keeper.overlay_id>=0?0:1,'Free-ball rendering disagrees with original held-ball state');
  return evidence;
}
function teammatesEvidence(value,filename){
  assert.equal(value.teammates.length,2);
  const evidence=renderEvidence(filename),walk=vm.runInContext('manifest',context),keeper=vm.runInContext('keeperManifest',context),match=vm.runInContext('matchManifest',context);
  for(const actor of value.teammates){
    const candidates=[actor.render_word===6 && ['/build/pwrgoal/walk-animations/atlases/',walk.graphics[String(actor.graphic_id)]],
      [keeperBase,keeper.render_variants[String(actor.render_word)]?.graphics[String(actor.graphic_id)]],
      ['/build/pwrgoal/match-animations/atlases/',match.render_variants[String(actor.render_word)]?.graphics[String(actor.graphic_id)]]];
    const pair=candidates.find(item=>item&&item[1]);assert.ok(pair,'Original teammate frame is absent');
    exactSprite(evidence,pair[0]+pair[1].atlas,pair[1],actor.render,actor.height);
  }
  return evidence;
}
function teamEvidence(value,filename){
  assert.equal(value.team.enabled,true);assert.equal(value.roster.length,22);
  const evidence=renderEvidence(filename),walk=vm.runInContext('manifest',context),keeper=vm.runInContext('keeperManifest',context),match=vm.runInContext('matchManifest',context),ai=vm.runInContext('aiManifest',context);
  const lookup=(id,word)=>[
    word===6&&['/build/pwrgoal/walk-animations/atlases/',walk.graphics[String(id)]],
    [keeperBase,keeper.render_variants[String(word)]?.graphics[String(id)]],
    ['/build/pwrgoal/match-animations/atlases/',match.render_variants[String(word)]?.graphics[String(id)]],
    ['/build/pwrgoal/ai-animations/atlases/',ai.render_variants[String(word)]?.graphics[String(id)]]
  ].find(pair=>pair&&pair[1]);
  for(const [index,indicator] of value.restart.indicators.entries()){
    const pair=lookup(indicator.graphic_id,indicator.render_word);assert.ok(pair,'Missing original restart indicator');
    assert.equal(indicator.render_word,0);assert.equal(indicator.height,0);
    const actual=exactSprite(evidence,pair[0]+pair[1].atlas,pair[1],indicator,0);
    assert.deepEqual(evidence.draw_calls[index],evidence.draw_calls[actual],'Original indicator requests must precede all actor bodies in their own order');
  }
  for(const a of value.roster){
    const body=lookup(a.graphic_id,a.render_word);assert.ok(body,'Missing roster body '+JSON.stringify(a));
    const bodyIndex=exactSprite(evidence,body[0]+body[1].atlas,body[1],a.render,a.render.height);
    let shadowIndex=-1;
    if(a.shadow.graphic_id>=0){
      assert.equal(a.shadow.graphic_id,0x3d5);assert.equal(a.shadow.render_word,0);assert.equal(a.shadow.render.height,0);
      const shadow=lookup(a.shadow.graphic_id,0);assert.ok(shadow,'Missing roster ground shadow');
      shadowIndex=exactSprite(evidence,shadow[0]+shadow[1].atlas,shadow[1],a.shadow.render,0);
      assert.ok(shadowIndex<bodyIndex,'Original ground shadow must remain behind the body');
    }
    if(a.overlay_id>=0){
      const overlay=lookup(a.overlay_id,a.overlay_word);assert.ok(overlay,'Missing roster overlay');
      const g=overlay[1],expected=[...g.rect,
        Math.round(560-a.overlay_render.x*.067-a.overlay_dx-g.anchor[0]),
        Math.round(326-(a.overlay_render.y-4096)*.067-a.overlay_render.height*.09-a.overlay_dy-g.anchor[1]),g.rect[2],g.rect[3]];
      const overlayIndex=evidence.draw_calls.findIndex(call=>call.asset===overlay[0]+g.atlas&&JSON.stringify(call.args)===JSON.stringify(expected));
      assert.ok(overlayIndex>=0,'Wrong screen-flip sign or crop for original contact overlay');
      if(shadowIndex>=0)assert.ok(shadowIndex<overlayIndex,'Ground shadow must precede the separate ball/contact layer');
      if(a.phase_id===4)assert.ok(overlayIndex<bodyIndex,'Keeper held-ball order');
      else assert.ok(overlayIndex>bodyIndex,'Fielder contact overlay order');
    }
  }
  if(value.official.enabled){
    const official=value.official,pair=lookup(official.graphic_id,official.render_word);
    assert.ok(pair,'Missing original official image');assert.equal(official.render_word,0);
    const bodyIndex=exactSprite(evidence,pair[0]+pair[1].atlas,pair[1],official.render,official.render.height);
    if(official.shadow.graphic_id>=0){
      assert.equal(official.shadow.graphic_id,0x3d5);assert.equal(official.shadow.render.height,0);
      const shadow=lookup(official.shadow.graphic_id,0);assert.ok(shadow,'Missing official ground shadow');
      const shadowIndex=exactSprite(evidence,shadow[0]+shadow[1].atlas,shadow[1],official.shadow.render,0);
      assert.ok(shadowIndex<bodyIndex,'Official ground shadow must precede its airborne body');
    }
    if(official.overlay_id>=0){
      const overlay=lookup(official.overlay_id,official.overlay_word);assert.ok(overlay,'Missing official paired image');
      assert.equal(official.overlay_dx,0);assert.equal(official.overlay_dy,0);
      const overlayIndex=exactSprite(evidence,overlay[0]+overlay[1].atlas,overlay[1],official.render,official.render.height);
      assert.ok(overlayIndex>bodyIndex,'Official paired image must follow the body');
    }
  }
  const held=!!(value.ball_flags&0x8000)&&value.roster.some(a=>a.phase_id===4&&a.address===value.ball.owner_address&&a.overlay_id>=0);
  assert.equal(evidence.draw_calls.filter(c=>c.asset.endsWith('/ball.png')).length,held?0:1);
  const officialLayers=value.official.enabled?1+Number(value.official.overlay_id>=0)+Number(value.official.shadow.graphic_id>=0):0;
  assert.equal(evidence.draw_calls.length,22+value.roster.filter(a=>a.overlay_id>=0).length+value.roster.filter(a=>a.shadow.graphic_id>=0).length+(held?0:1)+value.restart.indicators.length+officialLayers,'Duplicate/missing body, overlay, shadow, restart indicator, official or ball in full roster');
  assert.equal(evidence.canvas_text.filter(t=>t==='1P').length,value.team.selected_slot<0?0:1,'Selection marker count');
  return evidence;
}

(async()=>{
  vm.runInContext(script,context,{filename:'preview/index.html:script'});
  for(let i=0;i<100 && !frameCallbacks.length;i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(element('connection').textContent,'Native C · verbonden',element('message').textContent);
  assert.ok(imageLoads.length>0);
  assert.equal(new Set(imageLoads).size,imageLoads.length);
  assert.equal(state().mode,'keeper','Launch this check with play_pilot.py --mode keeper');
  assert.equal(element('mode').value,'keeper');
  const initial=state();
  await selectMode('practice');assert.equal(state().keeper.enabled,false);
  await reset();await tick(12);
  const idle=state();assert.equal(idle.player.speed,0);assert.equal(idle.player.x,0);
  assert.equal(idle.notice,'');
  element('sound').onclick();
  key('keydown','ArrowRight');await tick(36);
  const walking=state();assert.ok(walking.player.x<0);assert.ok(walking.possessed);
  key('keydown','Space');await tick(3);key('keyup','Space');await tick();
  const kicked=state();assert.equal(kicked.shots,1);assert.equal(kicked.ball.speed,60);
  assert.equal(kicked.notice,'');assert.ok(audioRequests.length>0);
  const practiceImage=renderEvidence('canvas-ground-kick.png');
  key('keyup','ArrowRight');await tick(36);assert.equal(state().phase_id,0);
  element('pause').onclick();const paused=state().tick;await tick(6);assert.equal(state().tick,paused);
  element('pause').onclick();
  await reset();
  element('left').events.pointerdown({pointerId:1,preventDefault(){}});await tick(36);
  element('left').events.pointerup();const touch=state();assert.ok(touch.player.x>0);
  windowEvents.blur();assert.ok(Object.values(vm.runInContext('controls',context)).every(value=>!value));
  key('keydown','KeyR');await vm.runInContext('commandQueue',context);await tick();
  assert.ok(state().tick<=2);assert.equal(state().player.x,0);

  await selectMode('keeper');assert.equal(state().keeper.enabled,true);
  await kick(3);
  const saveTrace=[];
  const saved=await until(value=>{healthy(value);saveTrace.push(value);return value.outcome==='saved'});
  assert.equal(saved.tick,42);
  assert.equal(saved.shots,1);assert.deepEqual(saved.score,[0,0]);
  assert.equal(saved.keeper.possessed,true);assert.equal(saved.possessed,false);
  assert.equal(saved.ball_task_stopped,true);assert.ok(saved.keeper.overlay_id>=0);
  assert.equal(saved.notice,'');assert.equal(saved.external_entry,0);
  assert.equal(element('owner').textContent,'bij keeper');
  const savedImage=keeperEvidence(saved,'canvas-keeper-saved.png');
  assert.ok(savedImage.canvas_text.includes('Gevangen'));
  const throwTrace=[];
  const thrown=await until(value=>{healthy(value);throwTrace.push(value);assert.deepEqual(value.score,[0,0]);assert.equal(value.shots,1);return !value.keeper.possessed});
  assert.equal(thrown.tick,190);assert.equal(thrown.match_state,0);assert.equal(thrown.outcome,'playing');
  assert.equal(thrown.ball_task_stopped,false);assert.equal(thrown.keeper.action,'uitworp');assert.equal(thrown.ball.speed,48);
  assert.ok(thrown.sound_events.includes(0x5b));
  const throwImage=keeperEvidence(thrown,'canvas-keeper-throw-release.png');
  const throwNormal=await until(value=>{healthy(value);throwTrace.push(value);return value.keeper.state===1});
  assert.equal(throwNormal.tick,274);assert.equal(throwNormal.outcome,'playing');
  for(const action of ['bal vasthouden','uitworp','herstellen','terug naar doel','positioneren'])assert.ok(throwTrace.some(value=>value.keeper.action===action),'Missing throw action '+action);
  key('keydown','ArrowLeft');await tick(16);key('keyup','ArrowLeft');assert.ok(state().player.x>throwNormal.player.x);

  await selectMode('keeper_kick');assert.equal(state().keeper.enabled,true);await kick(3);
  const kickedSave=await until(value=>{healthy(value);return value.outcome==='saved'});
  assert.equal(kickedSave.tick,42);assert.equal(kickedSave.keeper.possessed,true);
  const kickTrace=[];
  const bounce=await until(value=>{healthy(value);kickTrace.push(value);return value.keeper.action==='bal stuiten' && value.keeper.possessed && !value.ball_task_stopped});
  assert.deepEqual(bounce.score,[0,0]);
  const bounceImage=keeperEvidence(bounce,'canvas-keeper-bounce.png');
  const keeperKick=await until(value=>{healthy(value);kickTrace.push(value);assert.deepEqual(value.score,[0,0]);assert.equal(value.shots,1);return !value.keeper.possessed});
  assert.equal(keeperKick.tick,185);assert.equal(keeperKick.match_state,0);assert.equal(keeperKick.outcome,'playing');
  assert.equal(keeperKick.ball_task_stopped,false);assert.equal(keeperKick.keeper.action,'uittrap');assert.equal(keeperKick.ball.speed,48);
  assert.ok(keeperKick.sound_events.includes(0x7c));
  const kickImage=keeperEvidence(keeperKick,'canvas-keeper-kick-release.png');
  const kickNormal=await until(value=>{healthy(value);kickTrace.push(value);return value.keeper.state===1});
  assert.equal(kickNormal.tick,291);assert.equal(kickNormal.outcome,'playing');
  for(const action of ['bal vasthouden','bal stuiten','uittrap','herstellen','terug naar doel','positioneren'])assert.ok(kickTrace.some(value=>value.keeper.action===action),'Missing kick action '+action);

  await selectMode('open_goal');assert.equal(state().keeper.enabled,false);
  assert.equal(element('continue').hidden,true);
  await kick(3);
  const goal=await until(value=>{healthy(value);return value.outcome==='goal'});
  assert.equal(goal.tick,26);
  assert.deepEqual(goal.score,[1,0]);assert.equal(goal.own_goal,false);assert.equal(goal.shots,1);
  assert.equal(goal.notice,'');assert.equal(goal.external_entry,0);
  const netTrace=[goal];
  const skipReady=await until(value=>{healthy(value);netTrace.push(value);assert.deepEqual(value.score,[1,0]);assert.equal(value.shots,1);return value.flow.can_continue},300);
  assert.equal(skipReady.tick,216);assert.equal(skipReady.phase_id,0);
  assert.equal(skipReady.flow.queued_actor_callbacks,3);assert.ok(skipReady.flow.video_jobs>0);
  assert.equal(element('continue').hidden,false);
  assert.ok(new Set(netTrace.map(value=>JSON.stringify(value.ball))).size>1,'Goal net phase never moved the ball');
  assert.ok(netTrace.some(value=>value.ball_flags&0x80));
  const goalImage=teammatesEvidence(skipReady,'canvas-open-goal.png');
  assert.ok(goalImage.canvas_text.includes('Doelpunt'));
  assert.ok(goalImage.draw_calls.every(call=>!call.asset.startsWith(keeperBase)||call.asset.endsWith('render-0006.png')),'Keeper body rendered in open-goal mode');
  assert.equal(element('tick').textContent,'1 – 0 / 1');
  const requestsBefore=apiRequests.filter(url=>url==='/api/continue').length;
  key('keydown','ArrowRight');
  const firstContinue=element('continue').onclick();assert.equal(element('continue').disabled,true);
  const secondContinue=element('continue').onclick();await Promise.all([firstContinue,secondContinue]);
  assert.equal(apiRequests.filter(url=>url==='/api/continue').length-requestsBefore,1,'Concurrent clicks posted the original skip twice');
  assert.equal(state().tick,skipReady.tick);assert.equal(state().flow.skipped,true);
  assert.equal(state().flow.can_continue,false);assert.equal(element('continue').hidden,true);assert.equal(element('continue').disabled,false);
  assert.ok(Object.values(vm.runInContext('controls',context)).every(value=>!value));
  const restartTrace=[];let formation=null,kickoffFirst=null,kickoffRelease=null,formationImage=null,kickoffImage=null;
  const restarted=await until(value=>{
    healthy(value);restartTrace.push(value);assert.deepEqual(value.score,[1,0]);assert.equal(value.shots,1);assert.equal(element('continue').hidden,true);
    if(!formation && value.ball.owner_address===0x412ec8 && value.ball.x===0){
      formation=value;assert.equal(value.ball.y,4096);assert.equal(value.ball.speed,0);
      assert.deepEqual(value.teammates.map(actor=>actor.render),[{x:-64,y:4112},{x:-48,y:3904}]);
      formationImage=teammatesEvidence(value,'canvas-goal-formation.png');
    }
    if(!kickoffFirst && value.flow.kickoff_active){kickoffFirst=value;kickoffImage=teammatesEvidence(value,'canvas-kickoff.png')}
    if(kickoffFirst && !kickoffRelease && value.match_state===0){
      kickoffRelease=value;assert.equal(value.outcome,'playing');assert.equal(value.ball.speed,32);assert.ok(value.sound_events.includes(0x52));
    }
    return value.flow.kickoffs_completed===1;
  },400);
  assert.ok(formation && kickoffFirst && kickoffRelease);
  assert.equal(kickoffFirst.tick,skipReady.tick+180);assert.equal(kickoffRelease.tick,kickoffFirst.tick+15);assert.equal(restarted.tick,kickoffFirst.tick+39);
  assert.equal(restarted.flow.kickoff_actor,0x412ec8);assert.equal(restarted.ball.owner_address,0x412fc8);
  assert.ok(restarted.contacts>0);assert.equal(restarted.flow.active,false);assert.equal(restarted.flow.kickoff_active,false);
  assert.equal(restarted.flow.announcement_active,false);assert.equal(restarted.flow.fade_active,false);
  assert.equal(element('owner').textContent,'bij ontvanger');assert.equal(element('tick').textContent,'1 – 0 / 1');
  const restartImage=teammatesEvidence(restarted,'canvas-kickoff-complete.png');
  assert.ok(!restartImage.canvas_text.includes('Doelpunt'));assert.ok(!restartImage.canvas_text.includes('Aftrap'));
  key('keydown','ArrowLeft');await tick(16);key('keyup','ArrowLeft');assert.ok(state().player.x>restarted.player.x);assert.deepEqual(state().score,[1,0]);assert.equal(state().flow.kickoffs_completed,1);
  await reset();const afterGoalReset=state();
  assert.equal(afterGoalReset.mode,'open_goal');assert.equal(afterGoalReset.outcome,'playing');
  assert.deepEqual(afterGoalReset.score,[0,0]);assert.equal(afterGoalReset.shots,0);assert.equal(afterGoalReset.ball_task_stopped,false);
  assert.equal(afterGoalReset.flow.kickoffs_completed,0);assert.equal(element('continue').hidden,true);

  await selectMode('keeper');await kick(12);
  const isolatedDeflected=await until(value=>{healthy(value);return value.keeper.shadow.graphic_id===0x3d5},40);
  assert.equal(isolatedDeflected.tick,31);assert.equal(isolatedDeflected.keeper.possessed,false);
  assert.deepEqual(isolatedDeflected.score,[0,0]);assert.equal(isolatedDeflected.ball_task_stopped,false);
  assert.ok(isolatedDeflected.sound_events.includes(0x89));assert.ok(isolatedDeflected.sound_events.includes(0x6b));
  const isolatedDeflectedImage=keeperEvidence(isolatedDeflected,'canvas-keeper-deflect.png');
  const isolatedGetup=await until(value=>{healthy(value);return value.keeper.shadow.graphic_id<0},40);
  assert.equal(isolatedGetup.tick,61);
  const isolatedGetupImage=keeperEvidence(isolatedGetup,'canvas-keeper-getup.png');
  const isolatedDeflectNormal=await until(value=>{healthy(value);return value.keeper.state===1&&value.keeper.entry===0x1bfa8},40);
  assert.equal(isolatedDeflectNormal.tick,92);
  await reset();assert.equal(state().outcome,'playing');assert.equal(state().external_entry,0);assert.equal(state().notice,'');

  await selectMode('team');const teamInitial=state();healthy(teamInitial);
  assert.equal(teamInitial.team.actor_count,22);assert.equal(teamInitial.team.kickoff_active,true);
  assert.equal(new Set(teamInitial.roster.map(a=>a.address)).size,22);
  assert.deepEqual([0,1].map(side=>teamInitial.roster.filter(a=>a.side===side).length),[11,11]);
  const teamInitialImage=teamEvidence(teamInitial,'canvas-team-formation.png');
  const teamTrace=[];
  const teamKickoff=await until(value=>{healthy(value);teamTrace.push(value);return value.team.kickoffs_completed===1},60);
  assert.equal(teamKickoff.tick,40);assert.equal(teamKickoff.team.kickoff_active,false);
  assert.equal(teamKickoff.ball.owner_address,0x412fc8);assert.ok(teamKickoff.contacts>0);
  assert.equal(element('phase').textContent,'bewegen');
  assert.ok(teamKickoff.roster.find(a=>a.selected).human_flag);
  const teamKickoffImage=teamEvidence(teamKickoff,'canvas-team-receiver.png');
  const teamPass=await until(value=>{healthy(value);teamTrace.push(value);return value.shots>=1},320);
  assert.equal(teamPass.tick,296);assert.equal(teamPass.ball.speed,40);assert.ok(!(teamPass.ball_flags&0x8000));
  assert.ok(teamPass.team.selection_changes>1);assert.ok(teamPass.sound_events.includes(0x60));
  const teamPassImage=teamEvidence(teamPass,'canvas-team-ai-pass.png');
  const teamAerialClaim=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.some(a=>a.phase_id===6)},120);
  assert.equal(teamAerialClaim.tick,385);assert.equal(teamAerialClaim.ball.owner_address,0x412ec8);assert.ok(teamAerialClaim.ball_flags&0x8000);
  const firstAerial=teamAerialClaim.roster.find(a=>a.address===0x412ec8);assert.equal(firstAerial.shadow.graphic_id,0x3d5);assert.equal(firstAerial.graphic_id,4302);
  const teamAerialClaimImage=teamEvidence(teamAerialClaim,'canvas-team-aerial-claim.png');
  const teamAerialPass=await until(value=>{healthy(value);teamTrace.push(value);return value.shots===2},12);
  assert.equal(teamAerialPass.tick,389);assert.equal(teamAerialPass.ball.speed,42);assert.equal(teamAerialPass.ball.height,236);assert.ok(teamAerialPass.sound_events.includes(0x68));
  const teamAerialPassImage=teamEvidence(teamAerialPass,'canvas-team-aerial-pass.png');
  const teamAerialReturn=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.find(a=>a.address===0x412ec8).phase_id!==6},40);
  assert.equal(teamAerialReturn.tick,420);assert.equal(teamAerialReturn.roster.find(a=>a.address===0x412ec8).phase_id,0);
  const teamAerialShot=await until(value=>{healthy(value);teamTrace.push(value);return value.shots===3},40);
  assert.equal(teamAerialShot.tick,443);assert.equal(teamAerialShot.ball.owner_address,0x4132c8);assert.equal(teamAerialShot.ball.speed,64);assert.ok(teamAerialShot.sound_events.includes(0x69));
  const teamAerialShotImage=teamEvidence(teamAerialShot,'canvas-team-aerial-shot.png');
  const teamSaved=await until(value=>{healthy(value);teamTrace.push(value);return !!(value.ball_flags&0x8000)&&value.ball.owner_address===0x412dc8},40);
  assert.equal(teamSaved.tick,465);assert.equal(teamSaved.ball_task_stopped,true);
  const teamSavedImage=teamEvidence(teamSaved,'canvas-team-keeper-save.png');
  const teamSecondReturn=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.find(a=>a.address===0x4132c8).phase_id!==6},20);
  assert.equal(teamSecondReturn.tick,474);
  const teamReleased=await until(value=>{healthy(value);teamTrace.push(value);return !(value.ball_flags&0x8000)},310);
  assert.equal(teamReleased.tick,762);assert.equal(teamReleased.ball.speed,64);assert.equal(teamReleased.ball_task_stopped,false);assert.ok(teamReleased.sound_events.includes(0x7c));
  const teamReleasedImage=teamEvidence(teamReleased,'canvas-team-keeper-release.png');
  const teamReceivedAgain=await until(value=>{healthy(value);teamTrace.push(value);return value.contacts>=2},110);
  assert.equal(teamReceivedAgain.tick,851);assert.equal(teamReceivedAgain.ball.owner_address,0x4128c8);
  const teamGroundStart=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.some(a=>a.phase_id===7)},130);
  assert.equal(teamGroundStart.tick,954);assert.equal(teamGroundStart.roster.find(a=>a.phase_id===7).address,0x4130c8);
  assert.equal(teamGroundStart.roster.find(a=>a.phase_id===7).overlay_id,-1);
  const teamGroundStartImage=teamEvidence(teamGroundStart,'canvas-team-ground-start.png');
  const teamGroundRecovery=await until(value=>{healthy(value);teamTrace.push(value);return value.tick>=993},45);
  assert.equal(teamGroundRecovery.tick,993);assert.equal(teamGroundRecovery.roster.find(a=>a.address===0x4130c8).phase_id,7);
  const teamGroundRecoveryImage=teamEvidence(teamGroundRecovery,'canvas-team-ground-recovery.png');
  const teamGroundReturn=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.find(a=>a.address===0x4130c8).phase_id!==7},20);
  assert.equal(teamGroundReturn.tick,1007);assert.equal(teamGroundReturn.roster.find(a=>a.address===0x4130c8).phase_id,0);
  const teamGroundReturnImage=teamEvidence(teamGroundReturn,'canvas-team-ground-return.png');
  const teamGroundSecond=await until(value=>{healthy(value);teamTrace.push(value);return value.roster.some(a=>a.phase_id===7)},590);
  assert.equal(teamGroundSecond.tick,1577);
  const teamGroundContact=await until(value=>{healthy(value);teamTrace.push(value);return value.shots===4},8);
  assert.equal(teamGroundContact.tick,1579);assert.ok(teamGroundContact.sound_events.includes(0x89));
  assert.ok(!(teamGroundContact.ball_flags&0x8000));
  const teamGroundContactImage=teamEvidence(teamGroundContact,'canvas-team-ground-contact.png');
  const victim=value=>value.roster.find(a=>a.address===0x4128c8);
  const tackler=value=>value.roster.find(a=>a.address===0x4130c8);
  const teamReactionStart=await until(value=>{healthy(value);teamTrace.push(value);return victim(value).phase_id===8},4);
  assert.equal(teamReactionStart.tick,1580);assert.equal(victim(teamReactionStart).render.height,1);
  assert.equal(tackler(teamReactionStart).phase_id,7,'Victim reaction must preserve the ongoing ground action');
  const teamReactionAirborne=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1590},12);
  assert.equal(victim(teamReactionAirborne).render.height,145);
  assert.equal(victim(teamReactionAirborne).shadow.render.height,0);
  assert.deepEqual(victim(teamReactionAirborne).shadow.render,{x:victim(teamReactionAirborne).render.x,y:victim(teamReactionAirborne).render.y,height:0});
  const teamReactionAirborneImage=teamEvidence(teamReactionAirborne,'canvas-team-reaction-airborne.png');
  const teamReactionLanding=await until(value=>{healthy(value);teamTrace.push(value);return victim(value).render.height===0},12);
  assert.equal(teamReactionLanding.tick,1600);assert.ok(teamReactionLanding.sound_events.includes(0x6d));
  const teamReactionLandingImage=teamEvidence(teamReactionLanding,'canvas-team-reaction-landing.png');
  const teamReactionProne=await until(value=>{healthy(value);teamTrace.push(value);return victim(value).shadow.graphic_id<0},16);
  assert.equal(teamReactionProne.tick,1613);assert.equal(tackler(teamReactionProne).phase_id,7);
  const teamReactionProneImage=teamEvidence(teamReactionProne,'canvas-team-reaction-prone.png');
  const teamSecondGroundReturn=await until(value=>{healthy(value);teamTrace.push(value);return tackler(value).phase_id!==7},20);
  assert.equal(teamSecondGroundReturn.tick,1630);assert.equal(victim(teamSecondGroundReturn).phase_id,8);
  const teamReactionGetup=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1631},3);
  const teamReactionGetupImage=teamEvidence(teamReactionGetup,'canvas-team-reaction-getup.png');
  const teamReactionReturn=await until(value=>{healthy(value);teamTrace.push(value);return victim(value).phase_id!==8},40);
  assert.equal(teamReactionReturn.tick,1666);assert.equal(victim(teamReactionReturn).phase_id,0);
  const teamReactionReturnImage=teamEvidence(teamReactionReturn,'canvas-team-reaction-return.png');
  const leftKeeper=value=>value.roster.find(a=>a.address===0x412dc8);
  const teamKeeperJump=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1913},250);
  assert.equal(leftKeeper(teamKeeperJump).graphic_id,0x1fc7);
  assert.equal(leftKeeper(teamKeeperJump).render.height,0);assert.equal(leftKeeper(teamKeeperJump).height,69);
  assert.equal(leftKeeper(teamKeeperJump).shadow.graphic_id,0x3d5);
  assert.deepEqual(teamKeeperJump.sound_events,[0x6f,0x89,0x6b]);
  const teamKeeperJumpImage=teamEvidence(teamKeeperJump,'canvas-team-keeper-jump-start.png');
  const teamKeeperJumpPeak=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1925},15);
  assert.equal(leftKeeper(teamKeeperJumpPeak).render.height,432);
  assert.equal(leftKeeper(teamKeeperJumpPeak).shadow.render.height,0);
  const teamKeeperJumpPeakImage=teamEvidence(teamKeeperJumpPeak,'canvas-team-keeper-jump-peak.png');
  const teamKeeperJumpGetup=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1937},15);
  assert.equal(leftKeeper(teamKeeperJumpGetup).graphic_id,0x208b);
  assert.equal(leftKeeper(teamKeeperJumpGetup).render.height,69);assert.equal(leftKeeper(teamKeeperJumpGetup).height,0);
  assert.equal(leftKeeper(teamKeeperJumpGetup).shadow.graphic_id,0x3d5);assert.ok(teamKeeperJumpGetup.sound_events.includes(0x6d));
  const teamKeeperJumpGetupImage=teamEvidence(teamKeeperJumpGetup,'canvas-team-keeper-jump-getup.png');
  const teamBoundary=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1938},4);
  assert.equal(teamBoundary.external_component,0);assert.equal(teamBoundary.external_entry,0);
  assert.equal(teamBoundary.team.external_actor,0);assert.equal(teamBoundary.tick,1938);assert.equal(teamBoundary.match_state,4);
  assert.equal(leftKeeper(teamBoundary).render.height,0);assert.equal(leftKeeper(teamBoundary).shadow.graphic_id,-1);
  assert.equal(teamBoundary.shots,5);assert.equal(teamBoundary.contacts,3);
  assert.equal(teamBoundary.outcome,'playing');assert.equal(teamBoundary.restart.kind,1);
  assert.equal(teamBoundary.restart.match_entry,0xd300);assert.equal(teamBoundary.restart.match_wait,1);
  const teamBoundaryImage=teamEvidence(teamBoundary,'canvas-team-boundary.png');
  assert.ok(teamBoundaryImage.canvas_text.includes('Corner'));
  const cornerActor=value=>value.roster.find(a=>a.address===0x412ec8);
  const teamCornerSelected=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1939},3);
  assert.equal(teamCornerSelected.restart.actor,0x412ec8);assert.equal(teamCornerSelected.restart.match_wait,30);
  assert.ok(teamCornerSelected.sound_events.includes(0x71));
  const teamCornerCallback=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1969},32);
  assert.equal(teamCornerCallback.restart.pending_actor_callbacks,1);assert.equal(teamCornerCallback.restart.actor_callbacks_accepted,1);
  assert.equal(teamCornerCallback.restart.official_callbacks_requested,1);assert.equal(teamCornerCallback.restart.official_callbacks_accepted,0);
  const teamCornerApproach=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===1970},3);
  assert.equal(cornerActor(teamCornerApproach).phase_id,10);assert.equal(teamCornerApproach.restart.actor_entry,0x10afe);
  assert.equal(cornerActor(teamCornerApproach).graphic_id,0x1388);assert.equal(teamCornerApproach.flow.announcement_active,true);
  const teamCornerApproachImage=teamEvidence(teamCornerApproach,'canvas-team-corner-approach.png');
  const teamCornerAnnouncement=await until(value=>{healthy(value);teamTrace.push(value);return value.sound_events.includes(0x0a)},50);
  assert.equal(teamCornerAnnouncement.tick,2012);
  const teamCornerClaimed=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===2047},40);
  assert.equal(teamCornerClaimed.ball.owner_address,0x412ec8);assert.ok(teamCornerClaimed.ball_flags&0x8000);
  assert.equal(teamCornerClaimed.restart.actor_entry,0xe8da);assert.equal(teamCornerClaimed.flow.announcement_active,true);
  const teamCornerClaimedImage=teamEvidence(teamCornerClaimed,'canvas-team-corner-claimed.png');
  const teamCornerTextDone=await until(value=>{healthy(value);teamTrace.push(value);return !value.flow.announcement_active},70);
  assert.equal(teamCornerTextDone.tick,2112);
  const teamCornerAimStart=await until(value=>{healthy(value);teamTrace.push(value);return value.restart.indicators.length===12},3);
  assert.equal(teamCornerAimStart.tick,2113);assert.equal(teamCornerAimStart.restart.aim_radius,4);
  assert.equal(teamCornerAimStart.restart.aim_ready,false);assert.equal(teamCornerAimStart.restart.timer_word,60);
  const teamCornerAim=await until(value=>{healthy(value);teamTrace.push(value);return value.restart.aim_ready},35);
  assert.equal(teamCornerAim.tick,2145);assert.equal(teamCornerAim.restart.aim_radius,128);assert.equal(teamCornerAim.restart.timer_word,60);
  assert.equal(teamCornerAim.restart.indicators.length,12);
  assert.ok(teamCornerAim.restart.indicators.every(a=>a.graphic_id===0x221&&a.render_word===0&&a.height===0));
  const teamCornerAimImage=teamEvidence(teamCornerAim,'canvas-team-corner-aim.png');
  const teamCornerWindup=await until(value=>{healthy(value);teamTrace.push(value);return value.restart.actor_entry===0xea7e},65);
  assert.equal(teamCornerWindup.tick,2205);assert.equal(cornerActor(teamCornerWindup).graphic_id,0x1284);
  const teamCornerWindupImage=teamEvidence(teamCornerWindup,'canvas-team-corner-windup.png');
  const teamCornerRelease=await until(value=>{healthy(value);teamTrace.push(value);return value.match_state===0},35);
  assert.equal(teamCornerRelease.tick,2234);assert.equal(teamCornerRelease.shots,6);
  assert.equal(teamCornerRelease.ball.speed,40);assert.ok(!(teamCornerRelease.ball_flags&0x8000));assert.ok(teamCornerRelease.sound_events.includes(0x60));
  assert.equal(cornerActor(teamCornerRelease).phase_id,10);assert.equal(cornerActor(teamCornerRelease).graphic_id,0x12ac);
  const teamCornerReleaseImage=teamEvidence(teamCornerRelease,'canvas-team-corner-release.png');
  const teamCornerReturn=await until(value=>{healthy(value);teamTrace.push(value);return value.restart.corners_completed===1},40);
  assert.equal(teamCornerReturn.tick,2270);assert.equal(cornerActor(teamCornerReturn).phase_id,0);
  assert.equal(teamCornerReturn.restart.active,false);assert.equal(teamCornerReturn.restart.active_workers,0);assert.equal(teamCornerReturn.restart.indicators.length,0);
  const teamCornerReturnImage=teamEvidence(teamCornerReturn,'canvas-team-corner-return.png');
  const highBallMeasured={},highBallImages={};
  const sideHighActor=value=>value.roster.find(a=>a.address===0x4132c8);
  for(const [label,at,graphic,height,shadow] of [
    ['side_begin',2412,0x1806,0,0x3d5],['side_claim',2424,0x1808,135,0x3d5],
    ['side_release',2428,0x1157,156,0x3d5],['side_peak',2429,0x1157,157,0x3d5],
    ['side_scale',2432,0x1809,153,0x3d5],['side_landing',2445,0x180b,0,0x3d5],
    ['side_recovery',2451,0x1049,0,-1],['side_return',2497,0x11be,0,-1]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===at},150),actor=sideHighActor(value);
    assert.equal(actor.phase_id,label==='side_return'?0:11);assert.equal(actor.graphic_id,graphic);
    assert.equal(actor.render.height,height);assert.equal(actor.overlay_id,-1);assert.equal(actor.shadow.graphic_id,shadow);
    if(shadow>=0){assert.equal(actor.shadow.render.height,0);assert.equal(actor.shadow.render.x,actor.render.x);assert.equal(actor.shadow.render.y,actor.render.y)}
    if(label==='side_claim'){assert.equal(value.ball.owner_address,0x4132c8);assert.ok(value.ball_flags&0x8000)}
    if(label==='side_release'){assert.equal(value.shots,8);assert.deepEqual(value.sound_events,[0x69]);assert.ok(!(value.ball_flags&0x8000))}
    if(label==='side_landing')assert.deepEqual(value.sound_events,[0x74]);
    highBallMeasured[label]=value;highBallImages['high_'+label]=teamEvidence(value,'canvas-team-high-'+label+'.png');
  }
  const teamGoalMeasured={},teamGoalImages={};
  const teamCornerBoundary=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===2535},45);
  assert.equal(teamCornerBoundary.external_entry,0);assert.equal(teamCornerBoundary.goal.started,1);
  assert.equal(teamCornerBoundary.goal.last_goal_tick,2535);assert.equal(teamCornerBoundary.shots,9);assert.equal(teamCornerBoundary.contacts,5);
  assert.equal(teamCornerBoundary.match_state,2);assert.deepEqual(teamCornerBoundary.score,[0,1]);
  assert.equal(teamCornerBoundary.official.enabled,false);
  const teamCornerBoundaryImage=teamEvidence(teamCornerBoundary,'canvas-team-corner-next-boundary.png');
  for(const [label,at] of [['actors',2566],['camera_gate',2619],['slide',2838],['wait',3000]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===at},450);
    assert.equal(value.goal.started,1);assert.deepEqual(value.score,[0,1]);
    assert.equal(value.goal.active_actors,20);assert.equal(value.goal.accepted_actor_callbacks,20);
    assert.equal(value.official.enabled,false,'Official must not appear before its original goal callback');
    if(at===3000){
      assert.equal(value.goal.camera_wait,false);assert.equal(value.goal.arrivals,0);
      assert.equal(value.goal.result_word,0x304);assert.equal(value.goal.pending_presentation_tasks,3);
      assert.equal(value.goal.result_tasks.completed_queue_jobs,58);assert.equal(value.goal.result_tasks.accepted_callbacks,1);
      assert.equal(value.flow.can_continue,true);assert.equal(element('continue').hidden,false);
    }
    if(at>=2619){const scorer=value.roster.find(a=>a.address===value.goal.scorer);assert.equal(scorer.goal_variant,0xff04)}
    assert.equal(value.camera.updates,at-2535);
    teamGoalMeasured[label]=value;teamGoalImages['team_goal_'+label]=teamEvidence(value,'canvas-team-goal-'+label+'.png');
  }
  const automaticContinueCount=apiRequests.filter(url=>url==='/api/continue').length;
  for(const [label,at] of [['auto_final_pose',3150],['auto_formation',3153],['auto_result_clear',3179],
      ['auto_camera_settled',3271],['auto_arrivals',3314],['auto_signal',3396],['auto_whistle',3417],
      ['auto_kickoff',3459],['auto_release',3474],['auto_return',3498]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===at},200);
    assert.deepEqual(value.score,[0,1]);assert.equal(value.flow.skipped,false);assert.equal(value.camera.updates,at-2535);
    if(at>=3179){assert.equal(value.goal.result_word,0);assert.equal(value.goal.result_tasks.active_mask,0);assert.equal(value.goal.result_tasks.completed_queue_jobs,111);assert.equal(value.goal.result_tasks.accepted_callbacks,2)}
    if(at>=3271){assert.equal(value.camera.settle_completions,1);assert.equal(value.camera.settle_active,false)}
    if(at>=3314)assert.equal(value.goal.arrivals,21);
    if(at===3396)assert.equal(value.official.entry,0x7a76);
    if(at===3417)assert.ok(value.sound_events.includes(0x71));
    if(at===3459){assert.equal(value.team.kickoff_active,true);assert.equal(value.team.kickoffs_completed,1)}
    if(at===3474){assert.equal(value.outcome,'playing');assert.equal(value.match_state,0);assert.ok(value.sound_events.includes(0x52))}
    if(at===3498){assert.equal(value.team.kickoff_active,false);assert.equal(value.team.kickoffs_completed,2)}
    teamGoalMeasured[label]=value;teamGoalImages['team_goal_'+label]=teamEvidence(value,'canvas-team-goal-'+label+'.png');
  }
  assert.equal(apiRequests.filter(url=>url==='/api/continue').length,automaticContinueCount,'Automatic route used a continue request');
  for(const [label,at,entry] of [['route_begin',3776,0x1d870],['route_claim',3792,0x1d914],
      ['route_recovery',3793,0x1da12],['route_held',3843,0x1e93c],['route_release',4130,0x1ea2a],['route_normal',4209,0x1bfa8]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===at},600);
    const routeKeeper=value.roster.find(a=>a.address===0x412dc8);assert.equal(routeKeeper.phase_id,4);assert.deepEqual(value.score,[0,1]);
    if(at===3792)assert.equal(value.ball.owner_address,0x412dc8);
    if(at===3793){assert.equal(value.ball_task_stopped,true);assert.ok(routeKeeper.overlay_id>=0)}
    if(at===4130){assert.equal(value.ball_task_stopped,false);assert.ok(value.sound_events.includes(0x5b))}
    teamGoalMeasured[label]=value;teamGoalImages['team_goal_'+label]=teamEvidence(value,'canvas-team-'+label+'.png');
  }
  for(const [label,at,entry] of [['official_spin',4278,0x73f6],['official_air',4319,0x72c4],
      ['official_peak',4326,0x72c4],['official_landing',4335,0x7304],['official_getup',4515,0x7380],
      ['official_reregister',4546,0x7380],['official_return',4552,0x6fd0],['second_goal',5483,0x6fd0]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);return value.tick===at},1000);
    assert.equal(value.official.entry,entry);
    if(at===4278)assert.ok(value.sound_events.includes(0x80));
    if(at===4326){assert.equal(value.official.render.height,72);assert.equal(value.official.shadow.graphic_id,0x3d5)}
    if(at===4335){assert.ok(value.sound_events.includes(0x8e));assert.equal(value.official.shadow.graphic_id,-1)}
    if(at===4546)assert.equal(value.official.callback_entry,0x70e0);
    if(at===4552){assert.equal(value.official.callback_entry,0x70e0);assert.equal(value.official.render.height,0)}
    if(at===5483){assert.deepEqual(value.score,[0,2]);assert.equal(value.goal.started,2)}
    teamGoalMeasured[label]=value;teamGoalImages['team_goal_'+label]=teamEvidence(value,'canvas-team-'+label+'.png');
  }
  const automaticBoundary=await until(value=>value.external_entry!==0,50);
  assert.equal(automaticBoundary.tick,5526);assert.equal(automaticBoundary.external_entry,0x10296);assert.equal(automaticBoundary.team.external_actor,0x412ec8);
  assert.equal(automaticBoundary.official.callback_entry,0x70e0);
  teamGoalMeasured.auto_boundary=automaticBoundary;teamGoalImages.team_goal_auto_boundary=teamEvidence(automaticBoundary,'canvas-team-goal-auto-boundary.png');
  const cameraAtBoundary=automaticBoundary.camera;await tick(8);assert.deepEqual(state().camera,cameraAtBoundary);assert.equal(state().tick,5526);
  await reset();await until(value=>{healthy(value);return value.tick===3000},3002);
  const teamContinueCount=apiRequests.filter(url=>url==='/api/continue').length;
  await Promise.all([element('continue').onclick(),element('continue').onclick()]);
  assert.equal(apiRequests.filter(url=>url==='/api/continue').length-teamContinueCount,1);
  assert.equal(state().tick,3000);assert.equal(state().flow.skipped,true);assert.equal(state().flow.can_continue,false);
  assert.equal(element('continue').hidden,true);
  let firstGoalAction14=null;
  for(const [label,at] of [['formation',3018],['signal',3118],['whistle',3139],['kickoff',3181],['release',3196],['return',3220]]){
    const value=await until(value=>{healthy(value);teamTrace.push(value);if(!firstGoalAction14&&value.roster.some(a=>a.graphic_id===0x11b8))firstGoalAction14=value;return value.tick===at},110);
    assert.equal(value.goal.result_word,0x304,'Killed result tasks must not be marked completed');
    assert.equal(value.goal.result_tasks.active_mask,0);
    assert.deepEqual(value.score,[0,1]);assert.equal(value.official.enabled,true);
    if(at===3018){
      assert.equal(value.official.entry,0x6fd0);
    }
    if(at===3118)assert.equal(value.official.entry,0x7a76);
    if(at===3139)assert.ok(value.sound_events.includes(0x71),'Original marked signal word must request whistle71');
    if(at===3181){assert.equal(value.team.kickoff_active,true);assert.equal(value.team.kickoffs_completed,1)}
    if(at===3196){assert.equal(value.match_state,0);assert.equal(value.outcome,'playing');assert.ok(value.sound_events.includes(0x52))}
    if(at===3220){assert.equal(value.team.kickoff_active,false);assert.equal(value.team.kickoffs_completed,2)}
    teamGoalMeasured[label]=value;teamGoalImages['team_goal_'+label]=teamEvidence(value,'canvas-team-goal-'+label+'.png');
  }
  assert.ok(firstGoalAction14,'Original action14 waiting body is absent');teamGoalMeasured.first_action14=firstGoalAction14;
  await reset();key('keydown','ArrowRight');const teamInputTrace=[];
  const teamInputPass=await until(value=>{healthy(value);teamInputTrace.push(value);return value.shots>=1},450);
  assert.equal(teamInputPass.tick,427);assert.ok(teamInputPass.team.selection_changes>teamPass.team.selection_changes);
  assert.ok(teamInputTrace.some(value=>value.roster.some(a=>a.human_flag&&a.phase_id===1)),'Selected human never actually received control');
  const teamInputImage=teamEvidence(teamInputPass,'canvas-team-controlled-pass.png');
  const teamInputShot=await until(value=>{healthy(value);teamInputTrace.push(value);return value.shots===2},60);
  assert.equal(teamInputShot.tick,470);assert.equal(teamInputShot.ball.speed,64);assert.ok(teamInputShot.sound_events.includes(0x69));
  const teamInputShotImage=teamEvidence(teamInputShot,'canvas-team-controlled-aerial.png');
  const teamDeflected=await until(value=>{healthy(value);teamInputTrace.push(value);return leftKeeper(value).shadow.graphic_id===0x3d5},20);
  assert.equal(teamDeflected.tick,481);assert.equal(teamDeflected.ball_task_stopped,false);assert.ok(teamDeflected.sound_events.includes(0x89));assert.ok(teamDeflected.sound_events.includes(0x6b));
  assert.ok(teamDeflected.roster.some(a=>a.phase_id===6),'Keeper deflection must let the fielder finish its own action');
  const teamDeflectedImage=teamEvidence(teamDeflected,'canvas-team-keeper-deflect.png');
  const teamKeeperGetup=await until(value=>{healthy(value);teamInputTrace.push(value);return leftKeeper(value).shadow.graphic_id<0},40);
  assert.equal(teamKeeperGetup.tick,511);assert.ok(!teamKeeperGetup.roster.some(a=>a.phase_id===6));
  const teamKeeperGetupImage=teamEvidence(teamKeeperGetup,'canvas-team-keeper-getup.png');
  const teamReboundReceived=await until(value=>{healthy(value);teamInputTrace.push(value);return value.contacts>=2},30);
  assert.equal(teamReboundReceived.tick,526);
  const teamReboundShot=await until(value=>{healthy(value);teamInputTrace.push(value);return value.shots>=3},40);
  assert.equal(teamReboundShot.tick,554);
  const teamDeflectedAgain=await until(value=>{healthy(value);teamInputTrace.push(value);return leftKeeper(value).shadow.graphic_id===0x3d5},30);
  assert.equal(teamDeflectedAgain.tick,572);assert.ok(teamDeflectedAgain.sound_events.includes(0x89));
  const teamDeflectedAgainImage=teamEvidence(teamDeflectedAgain,'canvas-team-keeper-deflect-again.png');
  const teamKeeperDive=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===642},75);
  assert.equal(leftKeeper(teamKeeperDive).shadow.graphic_id,0x3d5);
  const teamKeeperDiveImage=teamEvidence(teamKeeperDive,'canvas-team-keeper-dive.png');
  const teamKeeperDiveCatch=await until(value=>{healthy(value);teamInputTrace.push(value);return (value.ball_flags&0x8000)&&value.ball.owner_address===0x412dc8},25);
  assert.equal(teamKeeperDiveCatch.tick,656);assert.equal(teamKeeperDiveCatch.ball_task_stopped,true);
  assert.ok(teamKeeperDiveCatch.sound_events.includes(0x6e));assert.ok(teamKeeperDiveCatch.sound_events.includes(0x89));
  const teamKeeperDiveLayers=await until(value=>{healthy(value);teamInputTrace.push(value);return leftKeeper(value).overlay_id>=0},3);
  assert.equal(teamKeeperDiveLayers.tick,657);assert.equal(leftKeeper(teamKeeperDiveLayers).shadow.graphic_id,0x3d5);
  assert.ok(leftKeeper(teamKeeperDiveLayers).render.height>0);assert.equal(leftKeeper(teamKeeperDiveLayers).shadow.render.height,0);
  const teamKeeperDiveCatchImage=teamEvidence(teamKeeperDiveLayers,'canvas-team-keeper-dive-catch.png');
  const teamKeeperDiveGetup=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===672},25);
  assert.equal(teamKeeperDiveGetup.tick,672);assert.ok(leftKeeper(teamKeeperDiveGetup).overlay_id>=0);
  assert.equal(leftKeeper(teamKeeperDiveGetup).height,0);
  assert.equal(leftKeeper(teamKeeperDiveGetup).render.height,30,'First get-up draw must retain the original cached pre-update height');
  assert.equal(leftKeeper(teamKeeperDiveGetup).shadow.graphic_id,0x3d5,'Same-interval dive shadow must not be discarded by the get-up draw');
  const teamKeeperDiveTransitionImage=teamEvidence(teamKeeperDiveGetup,'canvas-team-keeper-dive-transition.png');
  const teamKeeperDiveGetupGround=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===673},3);
  assert.equal(leftKeeper(teamKeeperDiveGetupGround).render.height,0);assert.equal(leftKeeper(teamKeeperDiveGetupGround).shadow.graphic_id,-1);
  const teamKeeperDiveGetupImage=teamEvidence(teamKeeperDiveGetupGround,'canvas-team-keeper-dive-getup.png');
  const teamKeeperDiveHeld=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===738},70);
  assert.equal(teamKeeperDiveHeld.ball_task_stopped,true);assert.equal(leftKeeper(teamKeeperDiveHeld).graphic_id,0x1f57);
  const teamKeeperDiveHeldImage=teamEvidence(teamKeeperDiveHeld,'canvas-team-keeper-dive-held.png');
  const teamKeeperDiveReleased=await until(value=>{healthy(value);teamInputTrace.push(value);return !(value.ball_flags&0x8000)},290);
  assert.equal(teamKeeperDiveReleased.tick,1014);assert.equal(teamKeeperDiveReleased.ball_task_stopped,false);
  assert.ok(teamKeeperDiveReleased.sound_events.includes(0x7c));
  const teamKeeperDiveReleaseImage=teamEvidence(teamKeeperDiveReleased,'canvas-team-keeper-dive-release.png');
  const teamKeeperDiveNormal=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1114},105);
  assert.equal(leftKeeper(teamKeeperDiveNormal).overlay_id,-1);assert.equal(leftKeeper(teamKeeperDiveNormal).shadow.graphic_id,-1);
  const contactActor=value=>value.roster.find(a=>a.address===0x4133c8);
  const contactVictim=value=>value.roster.find(a=>a.address===0x4125c8);
  const teamContactStart=await until(value=>{healthy(value);teamInputTrace.push(value);return contactActor(value).phase_id===9},90);
  assert.equal(teamContactStart.tick,1193);assert.equal(teamContactStart.ball.owner_address,0x4133c8);
  assert.ok(teamContactStart.ball_flags&0x8000);assert.ok(teamContactStart.sound_events.includes(0x6a));
  assert.equal(contactActor(teamContactStart).graphic_id,0xf94);assert.equal(contactActor(teamContactStart).shadow.graphic_id,-1);
  const teamContactStartImage=teamEvidence(teamContactStart,'canvas-team-contact-start.png');
  const teamContactVictimStart=await until(value=>{healthy(value);teamInputTrace.push(value);return contactVictim(value).phase_id===8},3);
  assert.equal(teamContactVictimStart.tick,1194);assert.equal(contactVictim(teamContactVictimStart).render.height,1);
  assert.equal(contactActor(teamContactVictimStart).phase_id,9);
  const teamContactAirborne=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1201},10);
  assert.equal(contactActor(teamContactAirborne).render.height,20);assert.equal(contactActor(teamContactAirborne).graphic_id,0x13d1);
  assert.equal(contactActor(teamContactAirborne).shadow.graphic_id,0x3d5);
  assert.equal(contactVictim(teamContactAirborne).phase_id,8);assert.equal(contactVictim(teamContactAirborne).shadow.graphic_id,0x3d5);
  const teamContactAirborneImage=teamEvidence(teamContactAirborne,'canvas-team-contact-airborne.png');
  const teamContactVictimPeak=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1204},6);
  assert.equal(contactVictim(teamContactVictimPeak).render.height,145);
  assert.equal(contactVictim(teamContactVictimPeak).shadow.render.height,0);
  const teamContactVictimPeakImage=teamEvidence(teamContactVictimPeak,'canvas-team-contact-victim-peak.png');
  const teamContactRecovery=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1207},6);
  assert.equal(contactActor(teamContactRecovery).render.height,0);assert.equal(contactActor(teamContactRecovery).shadow.graphic_id,-1);
  assert.equal(contactActor(teamContactRecovery).graphic_id,0xf94);assert.equal(contactVictim(teamContactRecovery).phase_id,8);
  const teamContactRecoveryImage=teamEvidence(teamContactRecovery,'canvas-team-contact-recovery.png');
  const teamContactReturn=await until(value=>{healthy(value);teamInputTrace.push(value);return contactActor(value).phase_id!==9},10);
  assert.equal(teamContactReturn.tick,1213);assert.equal(contactActor(teamContactReturn).phase_id,0);
  assert.equal(contactVictim(teamContactReturn).phase_id,8);
  const teamContactVictimLanding=await until(value=>{healthy(value);teamInputTrace.push(value);return contactVictim(value).render.height===0},4);
  assert.equal(teamContactVictimLanding.tick,1214);assert.ok(teamContactVictimLanding.sound_events.includes(0x6d));
  const teamContactVictimLandingImage=teamEvidence(teamContactVictimLanding,'canvas-team-contact-victim-landing.png');
  const teamContactVictimProne=await until(value=>{healthy(value);teamInputTrace.push(value);return contactVictim(value).shadow.graphic_id<0},16);
  assert.equal(teamContactVictimProne.tick,1227);assert.equal(contactVictim(teamContactVictimProne).phase_id,8);
  const teamContactVictimGetup=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1244},20);
  const teamContactVictimGetupImage=teamEvidence(teamContactVictimGetup,'canvas-team-contact-victim-getup.png');
  const teamContactVictimReturn=await until(value=>{healthy(value);teamInputTrace.push(value);return contactVictim(value).phase_id!==8},40);
  assert.equal(teamContactVictimReturn.tick,1279);assert.equal(contactVictim(teamContactVictimReturn).phase_id,0);
  const teamContactVictimReturnImage=teamEvidence(teamContactVictimReturn,'canvas-team-contact-return.png');
  const teamKeeperApproach=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1656},380);
  assert.equal(leftKeeper(teamKeeperApproach).graphic_id,0x2129);
  assert.deepEqual(leftKeeper(teamKeeperApproach).render,{x:6730,y:3704,height:0});
  assert.equal(leftKeeper(teamKeeperApproach).x,6715);assert.equal(leftKeeper(teamKeeperApproach).y,3725);
  assert.equal(leftKeeper(teamKeeperApproach).overlay_id,-1);assert.equal(leftKeeper(teamKeeperApproach).shadow.graphic_id,-1);
  assert.equal(teamKeeperApproach.ball_task_stopped,false);assert.equal(teamKeeperApproach.match_state,0);
  const teamKeeperApproachImage=teamEvidence(teamKeeperApproach,'canvas-team-keeper-approach.png');
  const teamKeeperApproachReady=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===1700},50);
  assert.equal(leftKeeper(teamKeeperApproachReady).graphic_id,0x21ed);
  assert.deepEqual(leftKeeper(teamKeeperApproachReady).render,{x:6305,y:4338,height:0});
  assert.equal(leftKeeper(teamKeeperApproachReady).overlay_id,-1);assert.equal(teamKeeperApproachReady.ball_task_stopped,false);
  const teamKeeperApproachReadyImage=teamEvidence(teamKeeperApproachReady,'canvas-team-keeper-approach-ready.png');
  const frontHighActor=value=>value.roster.find(a=>a.address===0x412fc8);
  for(const [label,at,graphic,height,shadow] of [
    ['front_begin',1702,0x1269,0,0x3d5],['front_keeper_claim',1713,0x126b,126,0x3d5],
    ['front_catch',1714,0x126b,135,0x3d5],['front_peak',1719,0x126b,157,0x3d5],
    ['front_landing',1735,0x126c,0,0x3d5],['front_catch_return',1743,0x126b,0,0x3d5],
    ['front_held',1744,0xf80,0,-1],['front_return',1788,0x11c5,0,-1]]){
    const value=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===at},65),actor=frontHighActor(value);
    assert.equal(actor.phase_id,label==='front_return'?0:11);assert.equal(actor.graphic_id,graphic);
    assert.equal(actor.render.height,height);assert.equal(actor.overlay_id,-1);assert.equal(actor.shadow.graphic_id,shadow);
    assert.equal(value.shots,6,'The fielder must not release a ball claimed by the keeper');
    if(shadow>=0){assert.equal(actor.shadow.render.height,0);assert.equal(actor.shadow.render.x,actor.render.x);assert.equal(actor.shadow.render.y,actor.render.y)}
    if(at>=1713){assert.equal(value.ball.owner_address,0x412dc8);assert.ok(value.ball_flags&0x8000);assert.equal(value.ball_task_stopped,true)}
    if(at===1713)assert.equal(leftKeeper(value).overlay_id,-1);
    if(at===1714){assert.equal(leftKeeper(value).graphic_id,0x1fac);assert.equal(leftKeeper(value).overlay_id,0x2326);assert.deepEqual(value.sound_events,[0x6e])}
    if(at===1735)assert.deepEqual(value.sound_events,[0x74]);
    if(at===1743){assert.equal(leftKeeper(value).graphic_id,0x1fac);assert.equal(leftKeeper(value).overlay_id,-1)}
    if(at===1744){assert.equal(leftKeeper(value).graphic_id,0x21a8);assert.equal(leftKeeper(value).overlay_id,0x22b3)}
    highBallMeasured[label]=value;highBallImages['high_'+label]=teamEvidence(value,'canvas-team-high-'+label+'.png');
  }
  const teamNormalCatchRelease=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===2020},240);
  assert.equal(teamNormalCatchRelease.ball_task_stopped,false);assert.equal(teamNormalCatchRelease.match_state,0);
  assert.ok(!(teamNormalCatchRelease.ball_flags&0x8000));assert.deepEqual(teamNormalCatchRelease.sound_events,[0x7c]);
  highBallMeasured.normal_catch_release=teamNormalCatchRelease;
  highBallImages.normal_catch_release=teamEvidence(teamNormalCatchRelease,'canvas-team-normal-catch-release.png');
  const teamNormalCatchReturned=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===2120},110);
  assert.equal(teamNormalCatchReturned.contacts,6);assert.equal(leftKeeper(teamNormalCatchReturned).overlay_id,-1);
  highBallMeasured.normal_catch_return=teamNormalCatchReturned;
  const state6Measured={},state6Images={};
  const state6Keeper=value=>value.roster.find(a=>a.address===0x4138c8);
  const state6Victim=value=>value.roster.find(a=>a.address===0x4125c8);
  for(const [label,at,graphic,overlay] of [
    ['begin',2360,0x2125,-1],['claim',2364,0x21fb,-1],['resume',2370,0x2203,-1],
    ['victim',2371,0x220b,-1],['recovery',2388,0x2032,0x23db],['held',2438,0x1f51,0x22a3],
    ['throw',2502,0x21b2,0x22bb],['release',2527,0x21b6,0x22bf],['normal',2616,0x2054,-1]]){
    const value=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===at},250);
    const keeper=state6Keeper(value),victim=state6Victim(value);
    assert.equal(keeper.graphic_id,graphic);assert.equal(keeper.overlay_id,overlay);
    assert.equal(keeper.shadow.graphic_id,-1,'State6 adds no ground-shadow request');
    if(at===2364){
      assert.equal(value.ball.owner_address,keeper.address);assert.ok(value.ball_flags&0x8000);
      assert.equal(victim.task_stopped,true);assert.equal(value.ball_task_stopped,false);
      assert.notDeepEqual(victim.render,keeper.render,'The other actor must keep its own world anchor');
      assert.ok(victim.graphic_id>=0x146e&&victim.graphic_id<0x1476);
    }
    if(at===2370){assert.equal(victim.task_stopped,false);assert.ok(value.sound_events.includes(0x6c))}
    if(at===2371){assert.equal(victim.phase_id,8);assert.equal(victim.shadow.graphic_id,0x3d5)}
    if(at>=2388&&at<=2502){assert.equal(value.ball_task_stopped,true);assert.ok(value.ball_flags&0x8000)}
    if(at===2527){assert.equal(value.ball_task_stopped,false);assert.ok(!(value.ball_flags&0x8000));assert.ok(value.sound_events.includes(0x5b))}
    if(at===2616){assert.equal(value.keeper.state,1);assert.equal(value.keeper.entry,0x1bfa8)}
    state6Measured[label]=value;state6Images['state6_'+label]=teamEvidence(value,'canvas-team-state6-'+label+'.png');
  }
  for(const [label,at] of [['field_begin',2755],['field_moving',2759],['field_deceleration',2775],['field_recovery',2800],['field_return',2829]]){
    const value=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===at},160);
    const actor=value.roster.find(a=>a.address===0x4130c8);
    assert.equal(actor.phase_id,at===2829?0:13);
    if(at===2755)assert.equal(actor.graphic_id,0x100f);
    if(at===2759)assert.equal(actor.graphic_id,0x1010);
    if(at===2775)assert.equal(actor.graphic_id,0x1011);
    assert.equal(actor.overlay_id,-1);
    state6Measured[label]=value;state6Images[label]=teamEvidence(value,'canvas-team-'+label+'.png');
  }
  for(const [label,at,graphic] of [['front_begin',5089,0x1813],['front_claim',5103,0x1813],
      ['front_hold',5104,0x181b],['front_shot_pose',5107,0x1823],['front_release',5108,0x1823],
      ['front_recovery',5120,0x182b],['front_return',5126,null]]){
    const value=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===at},2300);
    const actor=value.roster.find(a=>a.address===0x4132c8);
    assert.equal(actor.phase_id,at===5126?0:14);assert.equal(actor.render.height,0);
    if(graphic!==null){assert.equal(actor.graphic_id,graphic);assert.equal(actor.shadow.graphic_id,0x3d5)}
    if(at===5103){assert.equal(value.ball.owner_address,actor.address);assert.ok(value.ball_flags&0x8000)}
    if(at===5108){assert.equal(value.shots,19);assert.ok(value.sound_events.includes(0x69));assert.equal(value.ball.speed,65)}
    state6Measured[label]=value;state6Images[label]=teamEvidence(value,'canvas-team-'+label+'.png');
  }
  for(const [label,at,entry] of [['official_impact',7549,0x72c4],['official_impact_peak',7569,0x72c4],
      ['official_impact_land',7591,0x7304],['official_impact_getup',7771,0x7380],
      ['official_impact_register',7802,0x7380],['official_impact_return',7808,0x6fd0],['held_goal',8659,0x6fd0]]){
    const value=await until(value=>{healthy(value);teamInputTrace.push(value);return value.tick===at},2500);
    assert.equal(value.official.entry,entry);
    if(at===7569){assert.equal(value.official.render.height,462);assert.equal(value.official.shadow.graphic_id,0x3d5)}
    if(at===7591){assert.ok(value.sound_events.includes(0x8e));assert.equal(value.official.shadow.graphic_id,-1)}
    if(at===7802)assert.equal(value.official.callback_entry,0x70e0);
    if(at===8659){assert.deepEqual(value.score,[0,1]);assert.equal(value.goal.started,1)}
    state6Measured[label]=value;state6Images[label]=teamEvidence(value,'canvas-team-'+label+'.png');
  }
  const teamKeeperBoundary=await until(value=>{teamInputTrace.push(value);if(!value.external_entry)healthy(value);return value.outcome==='external'},100);
  key('keyup','ArrowRight');assert.equal(teamKeeperBoundary.tick,8741);assert.equal(teamKeeperBoundary.external_entry,0x10118);
  assert.equal(teamKeeperBoundary.team.external_actor,0x412ec8);
  const teamKeeperBoundaryImage=teamEvidence(teamKeeperBoundary,'canvas-team-keeper-boundary.png');
  await tick(8);assert.equal(state().tick,8741);
  await reset();assert.equal(state().team.kickoffs_completed,0);assert.equal(state().team.selection_changes,0);assert.equal(state().notice,'');
  assert.equal(state().goal.active,false);assert.equal(state().official.enabled,false);
  assert.ok(state().roster.every(a=>!a.task_stopped&&!a.goal_entry));

  const config=await (await fetch(new URL('/api/config',base))).json();
  const expectedAssets=new Set(Object.values(config.atlas.graphics).map(record=>config.asset_base+record.atlas).concat(config.asset_base+config.atlas.ball.file));
  for(const [atlas,assetBase] of [[config.keeper_atlas,config.keeper_asset_base],[config.match_atlas,config.match_asset_base],[config.ai_atlas,config.ai_asset_base]])for(const variant of Object.values(atlas.render_variants))for(const record of Object.values(variant.graphics))expectedAssets.add(assetBase+record.atlas);
  assert.deepEqual([...imageLoads].sort(),[...expectedAssets].sort(),'Client missed an advertised atlas page');
  for(const url of Object.values(config.audio))assert.ok(fs.existsSync(path.join(root,url)));
  for(const url of imageLoads){const response=await fetch(new URL(url,base));assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');assert.equal(hash(Buffer.from(await response.arrayBuffer())),hash(fs.readFileSync(path.join(root,url))))}
  assert.deepEqual(sourceHashes,Object.fromEntries(Object.keys(sourceHashes).map(file=>[file,hash(fs.readFileSync(path.join(root,file)))])),'Source changed during client validation');
  const result={passed:true,method:'Actual client JavaScript in Node VM, DOM event harness, real @napi-rs/canvas and real native-C HTTP server',
    browser_engine_executed:false,audio_playback_verified:false,
    source_sha256:sourceHashes,
    checks:['initial keeper mode, every configured image asset and HTTP delivery','stationary state','keyboard movement','short ground kick','follow-through completion','pause/resume','pointer movement','focus loss clears input','R resets state','sound preview assets resolve',
      'practice mode selection resets the exercise','short keeper shot reaches saved state with exact body/ball overlay, projection and no duplicate free ball',
      'keeper continues through original throw release at190 and normal positioning at274 without reset','keeper kick mode resumes the ball task for its holding bounce',
      'keeper kick release at185 and normal positioning at291 render exact original variants','open goal awards 1–0 once and advances net/presentation through original skip registration at216',
      'simultaneous Continue clicks post once, preserve the current tick, clear controls and hide the consumed button',
      'original formation and kickoff draw both additional actors with exact crops, render words, anchors and host geometry',
      'kickoff releases at411, completes at435 and transfers the ball to its receiver while retaining score and human movement',
      'reset clears goal score and restart state while preserving mode','charged isolated keeper shot deflects at31 with original body/shadow and sounds89/6b',
      'isolated keeper gets up at61 and returns to normal position at92 without a host reset',
      'team mode renders all22 bodies, original variants, overlay order, screen-flip offsets and a single selected-player marker',
      'team kickoff completes at40, receiver dribbles and AI releases original pass at296 with automatic selection changes',
      'first aerial claim at385, pass at389 and original shadow/body layers; action returns to AI at420 in the same update',
      'second actor completes aerial reception, shot at443 and return at474',
      'full-roster keeper catches at465, releases at762 and another fielder receives at851',
      'ground action begins954, uses its body-only original main/recovery images and returns to defense AI at1007 without an extra update',
      'second ground action begins1577, claims and releases the ball at1579 with sound89 and the victim callback',
      'victim reaction starts1580 in the callback update while the tackling actor stays active',
      'airborne victim body reaches worldheight145 while its independently projected original shadow remains at height0',
      'landing sound6d at1600, body-only prone1613 and getup1631 preserve exact original image variants',
      'second tackler returns1630 while victim recovery continues; victim resets and resumes AI at1666 in the same update',
      'keeper jump starts1913 with exact directed images, ground shadow and ordered sounds6f/89/6b',
      'jump peak1925 has bodyheight432 and ground shadow0; getup1937 retains cachedheight69 and same-interval shadow',
      'out at1938 starts original corner controller in that same update, selects412ec8 at1939 and begins the real actor action32 updates later',
      'corner waits for original announcement, executes real aim radius/countdowns and displays12 separate original indicator images',
      'corner releases on2234, completes65 sequence draws and resumes AI at2270 in the original reset interval',
      'neutral team starts high-ball31f16 at2412, claims2424 and releases2428 with the exact body/shadow layers and sound69',
      'high-ball body selection switches at the original full scale threshold; peak157 and the independent ground shadow preserve their geometry',
      'side-family landing2445 has sound74, common recovery2451 removes shadow and true RTS resumes AI2497 in the same update',
      'neutral team awards0-1 at2535 and dispatches all20 original goal actors at2566, preserving the incoming liveD6 and separate layers',
      'actual saved camera runs after goal2535; original visibility gate passes2619 and RNG selects the fully recovered ff04 slide',
      'real result tasks keep304 until scorer completion, exchange two accepted callbacks and finish111 video jobs before actual clear3179',
      'automatic route completes camera settle3271 and21 genuine arrivals3314 without any Continue request',
      'automatic official signal3396/whistle3417 leads to kickoff3459, release3474 and actual reset3498 with score0-1',
      'post-kickoff keeper state5 approaches3776, claims3792, recovers3793, holds3843, throws4130 and returns4209; official738a spins4278, jumps4319/peak72, lands4335, registers4546 and returns4552; second goal5483 reaches scorer10296 after5526 complete updates',
      'registered Continue at3000 is consumed once without advancing the tick or fabricating result-task completion',
      'real official reset renders after3018; action14 waits with original11b8 and full renderword',
      'official signal begins3118 and the marked original table requests whistle71 at3139',
      'second kickoff starts3181, releases3196 and completes3220 with score0-1 and no reset',
      'held human input changes original selection timeline, permits pass at427 and aerial shot at470',
      'keeper deflects at481 with exact original body/shadow order and sounds89/6b while the aerial actor continues',
      'keeper get-up at511 uses body-only images; rebound reception526 leads to a new shot554',
      'second keeper deflection572 continues through recovery to a new dive642 and original ball claim656',
      'diving catch657 displays all three original layers: ground shadow, held ball and body, with independent ground/body heights',
      'keeper get-up transition672 retains cached height30 and the same-interval ground shadow; next update673 has ground body/ball without shadow',
      'keeper reaches held-state display738, releases an original kick1014 and returns to normal1114 without reset',
      'contact action32bd8 starts1193, claims the ball with sound6a and begins its victim16ab2 on the next scheduled team update1194',
      'contact actor and victim retain independent action states, original body images and ground shadows during simultaneous flight',
      'contact height peaks20 at1201; victim reaches145 at1204 with shadowheight0',
      'contact lands1207 and returns to defense AI1213 without an extra update while victim continues',
      'victim landing1214 has sound6d; prone1227/getup1244/return1279 preserve exact images and remove the old ground shadow',
      'held-input keeper approach1e364 draws before movement at1656 and reaches its target by1700 without fabricating a catch',
      'held-input high-ball31c52 starts1702 and reaches height157 while keeper claims1713; the fielder invents no own claim or release',
      'normal keeper catch begins1714 with sound6e and exact overlay/body crops while the high-ball fielder continues independently',
      'fielder landing1735 has sound74; keeper draw-free catch return1743 removes overlay and held display starts1744',
      'four-direction high-ball action resumes AI1788 without another update, held ball releases2020 with sound7c and keeper returns normally2120',
      'keeper state6 claims2364 while the stopped other actor uses its own original21380 image and world anchor',
      'original resume and sound6c occur2370; victim16b66 starts2371 with independent body and ground shadow',
      'plain possession recovery2388 renders held ball before body and stops the ball task; held entry2438 follows the exact50 initialized draws',
      'throw starts2502 but the ball actually releases2527 with sound5b; keeper returns to normal2616',
      'held-input moving field action32722 begins2755, draws74 original pose/recovery intervals and returns2829 without an invented claim',
      'front action31810 begins5089, claims5103, holds5104, shoots5108 with sound69 and speed65, and returns to AI5126 in the same update',
      'official71ea contact starts7549, reaches height462 with independent ground shadow, lands7591, registers7802 and returns7808',
      'held-input goal8659 reaches original scorer10118 after8741 complete updates; unknown action freezes persistent state and reset clears all actor tasks'],
    image_assets_loaded:imageLoads,api_requests:apiRequests.length,audio_preview_requests:audioRequests.length,
    measured:{teamGoalMeasured,state6Measured,highBallMeasured,teamCornerBoundary,initial,idle,walking,kicked,touch,saved,thrown,throwNormal,kickedSave,bounce,keeperKick,kickNormal,goal,skipReady,formation,kickoffFirst,kickoffRelease,restarted,afterGoalReset,isolatedDeflected,isolatedGetup,isolatedDeflectNormal,teamInitial,teamKickoff,teamPass,teamAerialClaim,teamAerialPass,teamAerialReturn,teamAerialShot,teamSaved,teamSecondReturn,teamReleased,teamReceivedAgain,teamGroundStart,teamGroundRecovery,teamGroundReturn,teamGroundSecond,teamGroundContact,teamReactionStart,teamReactionAirborne,teamReactionLanding,teamReactionProne,teamSecondGroundReturn,teamReactionGetup,teamReactionReturn,teamKeeperJump,teamKeeperJumpPeak,teamKeeperJumpGetup,teamBoundary,teamInputPass,teamInputShot,teamDeflected,teamKeeperGetup,teamReboundReceived,teamReboundShot,teamDeflectedAgain,teamKeeperDive,teamKeeperDiveCatch,teamKeeperDiveLayers,teamKeeperDiveGetup,teamKeeperDiveGetupGround,teamKeeperDiveHeld,teamKeeperDiveReleased,teamKeeperDiveNormal,teamContactStart,teamContactVictimStart,teamContactAirborne,teamContactVictimPeak,teamContactRecovery,teamContactReturn,teamContactVictimLanding,teamContactVictimProne,teamContactVictimGetup,teamContactVictimReturn,teamKeeperBoundary},
    images:{...teamGoalImages,...state6Images,...highBallImages,practice:practiceImage,saved:savedImage,throw_release:throwImage,bounce:bounceImage,kick_release:kickImage,goal:goalImage,formation:formationImage,kickoff:kickoffImage,restarted:restartImage,keeper_deflect:isolatedDeflectedImage,keeper_getup:isolatedGetupImage,team_formation:teamInitialImage,team_receiver:teamKickoffImage,team_pass:teamPassImage,team_aerial_claim:teamAerialClaimImage,team_aerial_pass:teamAerialPassImage,team_aerial_shot:teamAerialShotImage,team_keeper_save:teamSavedImage,team_keeper_release:teamReleasedImage,team_ground_start:teamGroundStartImage,team_ground_recovery:teamGroundRecoveryImage,team_ground_return:teamGroundReturnImage,team_ground_contact:teamGroundContactImage,team_reaction_airborne:teamReactionAirborneImage,team_reaction_landing:teamReactionLandingImage,team_reaction_prone:teamReactionProneImage,team_reaction_getup:teamReactionGetupImage,team_reaction_return:teamReactionReturnImage,team_keeper_jump:teamKeeperJumpImage,team_keeper_jump_peak:teamKeeperJumpPeakImage,team_keeper_jump_getup:teamKeeperJumpGetupImage,team_boundary:teamBoundaryImage,team_corner_approach:teamCornerApproachImage,team_corner_claimed:teamCornerClaimedImage,team_corner_aim:teamCornerAimImage,team_corner_windup:teamCornerWindupImage,team_corner_release:teamCornerReleaseImage,team_corner_return:teamCornerReturnImage,team_corner_boundary:teamCornerBoundaryImage,team_controlled:teamInputImage,team_controlled_aerial:teamInputShotImage,team_keeper_deflect:teamDeflectedImage,team_keeper_getup:teamKeeperGetupImage,team_keeper_deflect_again:teamDeflectedAgainImage,team_keeper_dive:teamKeeperDiveImage,team_keeper_dive_catch:teamKeeperDiveCatchImage,team_keeper_dive_transition:teamKeeperDiveTransitionImage,team_keeper_dive_getup:teamKeeperDiveGetupImage,team_keeper_dive_held:teamKeeperDiveHeldImage,team_keeper_dive_release:teamKeeperDiveReleaseImage,team_contact_start:teamContactStartImage,team_contact_airborne:teamContactAirborneImage,team_contact_victim_peak:teamContactVictimPeakImage,team_contact_recovery:teamContactRecoveryImage,team_contact_victim_landing:teamContactVictimLandingImage,team_contact_victim_getup:teamContactVictimGetupImage,team_contact_return:teamContactVictimReturnImage,team_keeper_approach:teamKeeperApproachImage,team_keeper_approach_ready:teamKeeperApproachReadyImage,team_keeper_boundary:teamKeeperBoundaryImage},
    observations:{save_states:saveTrace.length,save_body_graphics:[...new Set(saveTrace.map(value=>value.keeper.graphic_id))],throw_states:throwTrace.length,kick_states:kickTrace.length,net_states:netTrace.length,restart_states:restartTrace.length,
      throw_actions:[...new Set(throwTrace.map(value=>value.keeper.action))],kick_actions:[...new Set(kickTrace.map(value=>value.keeper.action))],
      continue_requests:apiRequests.filter(url=>url==='/api/continue').length,teammate_variants:[...new Set(restartTrace.flatMap(value=>value.teammates.map(actor=>actor.render_word+':'+actor.graphic_id)))],
      team_states:teamTrace.length,team_input_states:teamInputTrace.length,team_selection_changes:teamBoundary.team.selection_changes,team_input_selection_changes:teamInputPass.team.selection_changes},
    limitations:['DOM layout, browser compatibility, real pointer capture and audible playback require a browser run.','Canvas images use the simplified host camera, not original F3 projection.']};
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({passed:true,checks:result.checks,api_requests:apiRequests.length,image_assets:imageLoads.length,browser_engine_executed:false},null,2));
})().catch(error=>{console.error(error);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify({passed:false,error:String(error),stack:error.stack,source_sha256:sourceHashes},null,2)+'\n');process.exitCode=1});
