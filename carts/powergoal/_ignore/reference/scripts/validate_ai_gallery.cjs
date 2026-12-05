/* Actual gallery JavaScript with real PNG/canvas operations. The lightweight
 * DOM harness verifies behavior and composition, not browser layout. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/ai-animations');
const html=fs.readFileSync(path.join(directory,'index.html'),'utf8');
const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
const canvas=createCanvas(720,420),elements={},callbacks=[],loaded=new Set(),pending=[];
const drawing=canvas.getContext('2d'),realDraw=drawing.drawImage.bind(drawing),drawCalls=[];
drawing.drawImage=(...args)=>{drawCalls.push(args);return realDraw(...args)};
function element(id){return elements[id] ||= {value:id==='lod'?'2':'',textContent:'',options:[],
  appendChild(option){this.options.push(option);if(this.options.length===1)this.value=String(option.value)},
  replaceChildren(){this.options=[];this.value=''}}}
class LocalImage extends Image{set src(url){loaded.add(url);const done=this.onload,failed=this.onerror;
  pending.push(new Promise((resolve,reject)=>{this.onload=(...args)=>{done(...args);resolve()};
    this.onerror=error=>{failed(error);reject(error)}}));super.src=fs.readFileSync(path.join(directory,url))}}
const context=vm.createContext({Image:LocalImage,requestAnimationFrame:fn=>callbacks.push(fn),
  document:{querySelector:selector=>selector==='#stage'?canvas:element(selector.slice(1)),
    createElement:()=>({value:'',textContent:''})}});
const evaluate=source=>vm.runInContext(source,context);
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
(async()=>{
  evaluate(script);await Promise.all(pending);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(loaded.size,6);assert.equal(callbacks.length,1);
  assert.equal(element('word').options.length,6);
  assert.equal(element('family').options.length,26);
  const words=[...element('word').options].map(x=>String(x.value));
  const keys=evaluate('Object.keys(sequences)');let draws=0,layered=0,aerial=0,ground=0,reaction=0,reactionShadow=0,contactAction=0,contactActionShadow=0,restartWalk=0,corner=0,cornerRelease=0,highBall=0,highBallShadow=0,goalUnderlay=0,official=0;
  for(const key of keys){
    const [family,lod,direction]=key.split('/');
    element('family').value=family;element('lod').value=lod;element('direction').value=direction;
    element('family').onchange();assert.equal(evaluate('tick'),0);
    const count=evaluate('sequence().length');
    let positions=family==='contact_action'?[0,3,4,8,13,14,19]:[0,Math.floor(count/2),count-1];
    if(family.startsWith('corner_kick_')){
      let start=0;
      for(const entry of evaluate('m.families[family.value].sequence_entries')){
        positions.push(start,start+entry.draw_updates-1);start+=entry.draw_updates;
      }
      assert.equal(start,count);
    }
    if(family.startsWith('high_ball_')||family==='goal_walking_underlay'||family.startsWith('official_')){
      // Include every update and the switch to direct recovery rendering.
      positions=Array.from({length:count},(_,index)=>index);
    }
    for(const word of words){
      element('word').value=word;
      for(const tick of new Set(positions)){
        drawCalls.length=0;evaluate(`tick=${tick};draw()`);draws++;
        assert.match(element('meta').textContent,/Update \d+\/\d+ · 0x/);
        if(family==='contact_left'||family==='contact_right'){
          assert.match(element('meta').textContent,/2 laag\/lagen$/);layered++;
        }
        if(family.startsWith('aerial_')){
          assert.match(element('meta').textContent,/2 laag\/lagen$/);aerial++;
          assert.equal(count,48);assert.equal(element('lod').options.length,4);
          assert.equal(drawCalls.length,2);
          const first=evaluate('sequence()[tick%sequence().length][0]');
          assert.equal(first.graphic_id,0x3d5);assert.equal(first.render_word,0);assert.equal(first.role,'shadow');
          const shadow=evaluate('m.render_variants[0].graphics[0x3d5]');
          assert.strictEqual(drawCalls[0][0],evaluate(`images[${JSON.stringify(shadow.atlas)}]`));
          assert.deepEqual(drawCalls[0].slice(1),[...shadow.rect,360-shadow.anchor[0]*3,350-shadow.anchor[1]*3,shadow.rect[2]*3,shadow.rect[3]*3]);
          const body=evaluate('m.render_variants[word.value].graphics[sequence()[tick%sequence().length][1].graphic_id]');
          assert.strictEqual(drawCalls[1][0],evaluate(`images[${JSON.stringify(body.atlas)}]`));
          assert.deepEqual(drawCalls[1].slice(1),[...body.rect,360-body.anchor[0]*3,350-body.anchor[1]*3,body.rect[2]*3,body.rect[3]*3]);
        }
        if(family.startsWith('ground_')){
          ground++;assert.equal(count,family==='ground_action'?39:14);
          assert.equal(element('lod').options.length,4);assert.equal(drawCalls.length,1);
          assert.match(element('meta').textContent,/1 laag\/lagen$/);
        }
        if(family.startsWith('reaction_')){
          reaction++;assert.equal(count,{reaction_airborne:33,reaction_forward_airborne:33,reaction_prone:1,reaction_getup:35}[family]);
          assert.equal(element('lod').options.length,4);
          const layers=evaluate('sequence()[tick%sequence().length]'),body=layers.at(-1);
          assert.equal(body.role,'body');assert.equal(body.pixel_dx,0);assert.equal(body.pixel_dy,0);
          assert.equal(drawCalls.length,family.endsWith('airborne')?2:1);
          if(family.endsWith('airborne')){
            reactionShadow++;assert.equal(layers[0].graphic_id,0x3d5);assert.equal(layers[0].render_word,0);
            assert.equal(layers[0].world_height,0);assert.equal(layers[0].pixel_dy,0);
            assert.equal(body.world_height,evaluate('m.families[family.value].world_height_words[tick]'));
          }else assert.equal(body.world_height,0);
          const g=evaluate('m.render_variants[word.value].graphics[sequence()[tick%sequence().length].at(-1).graphic_id]');
          assert.deepEqual(drawCalls.at(-1).slice(1),[...g.rect,360-g.anchor[0]*3,350-g.anchor[1]*3,g.rect[2]*3,g.rect[3]*3]);
          assert.match(element('meta').textContent,/wereldhoogte \d+ \(ankerweergave\)$/);
        }
        if(family==='contact_action'){
          contactAction++;assert.equal(count,20);assert.equal(element('lod').options.length,1);
          const layers=evaluate('sequence()[tick%sequence().length]'),body=layers.at(-1),air=tick>=4&&tick<14;
          assert.equal(drawCalls.length,air?2:1);assert.equal(body.graphic_id,(air?0x13d1:0xf94)+Number(direction));
          assert.equal(body.world_height,evaluate('m.families.contact_action.world_height_words[tick]'));
          assert.equal(body.pixel_dx,0);assert.equal(body.pixel_dy,0);
          if(air){contactActionShadow++;assert.equal(layers[0].graphic_id,0x3d5);assert.equal(layers[0].render_word,0);assert.equal(layers[0].world_height,0)}
          for(let index=0;index<layers.length;index++){
            const g=evaluate(`m.render_variants[sequence()[tick][${index}].render_word??word.value].graphics[sequence()[tick][${index}].graphic_id]`);
            assert.deepEqual(drawCalls[index].slice(1),[...g.rect,360-g.anchor[0]*3,350-g.anchor[1]*3,g.rect[2]*3,g.rect[3]*3]);
          }
          assert.match(element('meta').textContent,/wereldhoogte \d+ \(ankerweergave\)$/);
        }
        if(family.startsWith('restart_')||family.startsWith('corner_kick_')){
          assert.equal(drawCalls.length,1);
          const spec=evaluate('m.families[family.value]'),body=evaluate('sequence()[tick][0]');
          let offset;
          if(family.startsWith('restart_')){
            restartWalk++;assert.equal(count,40);assert.equal(element('lod').options.length,6);
            assert.match(element('lod').options[Number(lod)].textContent,Number(lod)<3?/Veldspeler/:/Keeper/);
            offset=(((tick+1)*2)%80)&0xf8;
          }else{
            corner++;assert.equal(element('lod').options.length,3);
            assert.equal(count,family==='corner_kick_e3be'?65:59);
            assert.equal(spec.release_draw_update,family==='corner_kick_e3be'?30:24);
            let elapsed=0;
            const entry=spec.sequence_entries.find(e=>{elapsed+=e.draw_updates;return tick<elapsed});
            offset=entry.pose_offset;
            if(tick+1===spec.release_draw_update){cornerRelease++;assert.match(element('meta').textContent,/BAL VRIJ$/)}
            else assert.doesNotMatch(element('meta').textContent,/BAL VRIJ/);
          }
          assert.equal(body.graphic_id,(spec.bases[Number(lod)]+offset+Number(direction))&65535);
          assert.equal(body.pixel_dx,0);assert.equal(body.pixel_dy,0);assert.equal(body.role,'body');
          const g=evaluate('m.render_variants[word.value].graphics[sequence()[tick][0].graphic_id]');
          assert.deepEqual(drawCalls[0].slice(1),[...g.rect,360-g.anchor[0]*3,350-g.anchor[1]*3,g.rect[2]*3,g.rect[3]*3]);
        }
        if(family==='goal_walking_underlay'||family.startsWith('official_')){
          const spec=evaluate('m.families[family.value]'),layer=evaluate('sequence()[tick][0]');
          assert.equal(drawCalls.length,1);assert.equal(element('lod').options.length,3);
          const walking=family!=='official_idle';assert.equal(count,walking?40:1);
          const offset=walking?(((tick+1)*2)%80)&0xf8:0;
          assert.equal(layer.graphic_id,(spec.bases[Number(lod)]+offset+Number(direction))&65535);
          const actualWord=family.startsWith('official_')?0:Number(word);
          if(family.startsWith('official_')){official++;assert.equal(layer.render_word,0);assert.equal(layer.role,'official')}
          else{goalUnderlay++;assert.equal(layer.role,'body')}
          const g=evaluate(`m.render_variants[${actualWord}].graphics[sequence()[tick][0].graphic_id]`);
          assert.deepEqual(drawCalls[0].slice(1),[...g.rect,360-g.anchor[0]*3,350-g.anchor[1]*3,g.rect[2]*3,g.rect[3]*3]);
          assert.equal(layer.pixel_dx,0);assert.equal(layer.pixel_dy,0);
        }
        if(family.startsWith('high_ball_')){
          highBall++;assert.equal(count,family==='high_ball_31c52'?86:85);assert.equal(canvas.height,560);
          assert.equal(element('lod').options.length,6);
          const spec=evaluate('m.families[family.value]'),frame=spec.example_frames[tick];
          const layers=evaluate('sequence()[tick]'),body=layers.at(-1);
          assert.equal(spec.world_height_peak,157);
          assert.equal(body.role,'body');assert.equal(body.world_height,frame.world_height);
          assert.equal(body.pixel_dx,0);assert.equal(body.pixel_dy,0);
          const facing=(frame.facing_stage==='initial'?spec.initial_facing_by_direction:spec.recovery_facing_by_direction)[Number(direction)];
          let graphic;
          if(frame.shadow_when_visible){
            highBallShadow++;assert.equal(layers.length,2);
            assert.equal(layers[0].graphic_id,0x3d5);assert.equal(layers[0].render_word,0);
            assert.equal(layers[0].world_height,0);assert.equal(layers[0].pixel_dx,0);assert.equal(layers[0].pixel_dy,0);
            const offset=family==='high_ball_31c52'?((facing>>>4)&12):spec.helper_direction_offsets[facing>>>5];
            graphic=(spec.bases[Number(lod)]+offset+frame.pose_word)&65535;
          }else{
            assert.equal(layers.length,1);assert.equal(frame.render_helper,0x1796e);
            assert.equal(frame.world_height,0);
            graphic=(frame.render_base+(((facing&0xff00)|((facing+16)&255))>>>5))&65535;
          }
          assert.equal(body.graphic_id,graphic);assert.equal(drawCalls.length,layers.length);
          for(let index=0;index<layers.length;index++){
            const g=evaluate(`m.render_variants[sequence()[tick][${index}].render_word??word.value].graphics[sequence()[tick][${index}].graphic_id]`);
            assert.deepEqual(drawCalls[index].slice(1),[...g.rect,360-g.anchor[0]*3,350-g.anchor[1]*3,g.rect[2]*3,g.rect[3]*3]);
            assert(350-g.anchor[1]*3>=0&&350+(g.rect[3]-g.anchor[1])*3<=canvas.height,'entire native high-ball image fits its presentation canvas');
          }
          assert.match(element('meta').textContent,/wereldhoogte \d+ \(ankerweergave\)$/);
          assert.doesNotMatch(element('meta').textContent,/BAL VRIJ/);
        }
      }
    }
  }
  for(const family of ['contact_left','contact_right','lob_follow','aerial_first','aerial_second','ground_action','ground_recovery','reaction_airborne','reaction_forward_airborne','reaction_prone','reaction_getup']){
    element('family').value=family;element('lod').value='2';element('direction').value='0';element('word').value='0';
    evaluate(family.endsWith('airborne')?'tick=10;draw()':family.startsWith('ground_')||family==='reaction_getup'?'tick=Math.floor(sequence().length/2);draw()':'tick=0;draw()');
    fs.writeFileSync(path.join(directory,'gallery-'+family+'.png'),canvas.toBuffer('image/png'));
  }
  element('family').value='contact_action';element('family').onchange();assert.equal(element('lod').value,'0');
  element('direction').value='0';element('word').value='0';
  for(const [phase,tick] of [['start',0],['airborne',8],['recovery',14]]){
    evaluate(`tick=${tick};draw()`);
    fs.writeFileSync(path.join(directory,'gallery-contact_action_'+phase+'.png'),canvas.toBuffer('image/png'));
  }
  for(const [family,lod,tick,suffix] of [
    ['restart_approach',2,20,'restart_approach'],['restart_adjust',2,20,'restart_adjust'],
    ['restart_approach',5,20,'restart_approach_keeper'],['restart_adjust',5,20,'restart_adjust_keeper'],
    ['corner_kick_e3be',2,11,'corner_prepare'],['corner_kick_e3be',2,29,'corner_release_long'],
    ['corner_kick_e3be',2,64,'corner_follow'],['corner_kick_e3ec',2,23,'corner_release_short']]){
    element('family').value=family;element('lod').value=String(lod);element('family').onchange();
    element('direction').value='0';element('word').value='0';evaluate(`tick=${tick};draw()`);
    fs.writeFileSync(path.join(directory,'gallery-'+suffix+'.png'),canvas.toBuffer('image/png'));
  }
  for(const [family,landing,recovery] of [['high_ball_31c52',33,42],['high_ball_31f16',33,39]]){
    element('family').value=family;element('lod').value='2';element('family').onchange();
    element('direction').value='0';element('word').value='3';
    for(const [phase,tick] of [['prepare',0],['peak',17],['landing',landing],['recovery',recovery]]){
      evaluate(`tick=${tick};draw()`);
      fs.writeFileSync(path.join(directory,'gallery-'+family+'_'+phase+'.png'),canvas.toBuffer('image/png'));
    }
    element('lod').value='5';evaluate('tick=17;draw()');
    fs.writeFileSync(path.join(directory,'gallery-'+family+'_enlarged.png'),canvas.toBuffer('image/png'));
  }
  for(const [family,lod,tick,suffix] of [
    ['goal_walking_underlay',2,0,'goal-underlay-start'],['goal_walking_underlay',2,19,'goal-underlay-middle'],
    ['official_idle',2,0,'official-idle'],['official_walk',2,19,'official-walk']]){
    element('family').value=family;element('lod').value=String(lod);element('family').onchange();
    element('direction').value='0';element('word').value='3';evaluate(`tick=${tick};draw()`);
    fs.writeFileSync(path.join(directory,'gallery-'+suffix+'.png'),canvas.toBuffer('image/png'));
  }
  assert.equal(evaluate('playing'),true);element('play').onclick();assert.equal(evaluate('playing'),false);
  const paused=evaluate('tick');evaluate('frame(100)');assert.equal(evaluate('tick'),paused);
  element('play').onclick();assert.equal(evaluate('playing'),true);evaluate('frame(150)');assert(evaluate('tick')>paused);
  const report={passed:true,browser_engine_executed:false,
    method:'Actual offline gallery JavaScript in Node VM, DOM event harness and real @napi-rs/canvas PNG rendering',
    timed_examples:keys.length,render_words:words.map(Number),draws_checked:draws,two_layer_draws_checked:layered+aerial+reactionShadow+contactActionShadow+highBallShadow,
    contact_body_overlay_draws_checked:layered,
    aerial_body_shadow_draws_checked:aerial,
    ground_action_body_draws_checked:ground,
    victim_reaction_draws_checked:reaction,victim_reaction_body_shadow_draws_checked:reactionShadow,
    complete_contact_action_draws_checked:contactAction,contact_action_body_shadow_draws_checked:contactActionShadow,
    restart_walk_draws_checked:restartWalk,corner_draws_checked:corner,corner_release_markers_checked:cornerRelease,
    complete_high_ball_draws_checked:highBall,high_ball_body_shadow_draws_checked:highBallShadow,
    goal_walking_underlay_draws_checked:goalUnderlay,official_draws_checked:official,
    atlas_files_loaded:[...loaded],html_sha256:digest(path.join(directory,'index.html')),
    input_sha256:Object.fromEntries(['index.html','examples.json','atlases/atlases.json'].map(file=>['build/pwrgoal/ai-animations/'+file,digest(path.join(directory,file))])),
    sources_sha256:Object.fromEntries(['scripts/validate_ai_gallery.cjs','powergoal/ai_animations.py','powergoal/goal_animations.py'].map(file=>[file,digest(path.join(root,file))])),
    checks:['all family/LOD/direction/render-word combinations','first/middle/last sequence positions',
      'contact body and overlay composition','aerial shadow word0 drawn before body at common world anchor','all four original aerial detail bases','ground action and recovery: original durations, four detail bases, body only','both victim falling routes and shared prone/get-up: all four bases, explicit world-height metadata, no invented pixel offset','complete20-draw contact action, single direct-ID detail choice, phase boundaries and airborne-only ground shadow','restart approach/adjust: all six original bases, distinct detail labels, phase wrap and unchanged body pivots','both complete corner sequences: first/last draw of every pose, 65/59 total draws, release markers30/24, allLOD/direction/renderwords, no shadow or overlay','both complete high-ball examples: all86/85 updates, six body table slots, original initial/recovery facing maps, native pivots, separate world height, shadow during custom phases only, no false ball-release marker','goal10d52 underlay and official idle/walk: all threeLOD/eightdirections, complete40-update speed20 cycle, official word0 and native pivots','play/pause and original tick clock'],
    limitations:['Browser layout and browser-specific behavior are not tested by this harness.',
      'Gallery has a fixed captured palette and does not reconstruct the original camera or sprite queue.',
      'Victim, contact-action and high-ball world height is metadata. Gallery composition aligns native image pivots without a world-height trajectory; runtime body and ground-shadow projections are separate.']};
  fs.writeFileSync(path.join(directory,'gallery-validation.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
