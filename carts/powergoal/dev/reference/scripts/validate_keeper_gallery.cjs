/* Run the actual offline gallery script with real PNG/canvas operations.
 * This DOM harness is not a browser-layout or browser-compatibility check. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/keeper-animations');
const html=fs.readFileSync(path.join(directory,'index.html'),'utf8');
const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
const canvas=createCanvas(640,440),elements={},callbacks=[],loaded=new Set();
const drawing=canvas.getContext('2d'),realDraw=drawing.drawImage.bind(drawing),drawCalls=[];
drawing.drawImage=(...args)=>{drawCalls.push(args);return realDraw(...args)};
let now=0;
function element(id){return elements[id] ||= {value:'',checked:id==='overlay',textContent:'',hidden:false,options:[],
  add(option){this.options.push(option);if(this.options.length===1)this.value=option.value},
  replaceChildren(){this.options=[];this.value=''}}}
class LocalImage extends Image{set src(url){loaded.add(url);super.src=fs.readFileSync(path.join(directory,url))}}
const context=vm.createContext({console,Image:LocalImage,Option:function(text,value){this.text=text;this.value=value},
  performance:{now:()=>now},requestAnimationFrame:fn=>callbacks.push(fn),
  document:{querySelector:selector=>selector==='#stage'?canvas:element(selector.slice(1)),addEventListener(){}}});
const evaluate=source=>vm.runInContext(source,context);
async function redraw(){drawCalls.length=0;await evaluate('draw()');assert.match(element('meta').textContent,/Graphic-ID 0x/)}

(async()=>{
  evaluate(script);await redraw();
  const families=evaluate('Object.keys(data.families)');let selections=0,diveDraws=0,jumpDraws=0,state6Draws=0;
  for(const name of families){
    element('family').value=name;element('family').onchange();
    const lodCount=element('lod').options.length;
    for(let lod=0;lod<lodCount;lod++){
      element('lod').value=String(lod);element('lod').onchange();
      element('direction').value=element('direction').options.at(-1).value;
      element('direction').onchange();element('next').onclick();await redraw();
      assert.equal(Number(element('frame').value),1 % evaluate('variant().entries.length'));
      selections++;
    }
  }
  element('family').value='held_ball';element('family').onchange();await redraw();
  assert.equal(evaluate('layers().length'),2);
  fs.writeFileSync(path.join(directory,'gallery-held-ball.png'),canvas.toBuffer('image/png'));
  element('overlay').checked=false;element('overlay').onchange();await redraw();assert.equal(evaluate('layers().length'),1);
  element('overlay').checked=true;
  element('family').value='airborne_observed';element('family').onchange();await redraw();
  assert.equal(element('direction').options.length,1);
  for(const value of ['2','49','50','5']){element('word').value=value;element('word').onchange();await redraw()}
  element('play').onclick();assert.equal(evaluate('playing'),true);
  assert.equal(callbacks.length,1);now=100;callbacks.shift()(now);await redraw();
  assert.equal(evaluate('pose'),1);element('play').onclick();assert.equal(evaluate('playing'),false);
  fs.writeFileSync(path.join(directory,'gallery-airborne.png'),canvas.toBuffer('image/png'));
  for(const name of ['throw','keeper_kick']){
    element('family').value=name;element('family').onchange();element('frame').value='3';element('frame').oninput();await redraw();
    assert.match(element('timing').textContent,/Selector 0x/);
    fs.writeFileSync(path.join(directory,'gallery-'+name+'.png'),canvas.toBuffer('image/png'));
  }
  for(const name of ['deflection','deflection_recovery']){
    element('family').value=name;element('family').onchange();
    element('frame').value=String(Math.min(2,evaluate('variant().entries.length')-1));element('frame').oninput();await redraw();
    assert.equal(evaluate('layers().length'),name==='deflection'?2:1);
    if(name==='deflection')assert.equal(evaluate('layers()[0].graphic_id'),0x3d5);
    fs.writeFileSync(path.join(directory,'gallery-'+name+'.png'),canvas.toBuffer('image/png'));
  }
  for(const name of ['dive_catch','dive_catch_recovery','carrying_reposition']){
    element('family').value=name;element('family').onchange();
    for(let lod=0;lod<element('lod').options.length;lod++){
      element('lod').value=String(lod);element('lod').onchange();
      const count=evaluate('variant().entries.length');
      for(const dir of element('direction').options){
        element('direction').value=String(dir.value);
        for(const word of element('word').options){
          element('word').value=String(word.value);
          for(const pose of new Set([0,Math.floor(count/2),count-1])){
            element('frame').value=String(pose);element('frame').oninput();
            for(const withBall of [false,true]){
              element('overlay').checked=withBall;await redraw();diveDraws++;
              const ids=JSON.parse(evaluate('JSON.stringify(layers().map(g=>g.graphic_id))'));
              const body=evaluate(`variant().entries[${pose}].graphic_id+Number(direction.value)`);
              const ball=evaluate(`variant().overlay_entries[${pose}]+Number(direction.value)`);
              assert.deepEqual(ids,[...(name==='dive_catch'?[0x3d5]:[]),...(withBall?[ball]:[]),body]);
              assert.equal(drawCalls.length,ids.length);
              const pivot=[];
              for(let i=0;i<ids.length;i++){
                const g=evaluate(`layers()[${i}]`),args=drawCalls[i].slice(1),scale=args[6]/g.rect[2];
                assert.deepEqual(args.slice(0,4),[...g.rect]);
                assert.equal(args[7],g.rect[3]*scale);
                pivot.push([args[4]+g.anchor[0]*scale,args[5]+g.anchor[1]*scale]);
              }
              assert(pivot.every(p=>p[0]===pivot[0][0]&&p[1]===pivot[0][1]),'Native image pivots must align in the no-world-projection gallery');
            }
          }
        }
      }
    }
    element('lod').value='0';element('lod').onchange();element('direction').value='0';
    element('word').value='5';element('overlay').checked=true;
    element('frame').value='2';element('frame').oninput();await redraw();
    fs.writeFileSync(path.join(directory,'gallery-'+name+'.png'),canvas.toBuffer('image/png'));
  }
  element('family').value='jumping_deflection';element('family').onchange();
  assert.equal(element('lod').options.length,4);assert.equal(element('direction').options.length,8);
  for(let variant=0;variant<4;variant++){
    element('lod').value=String(variant);element('lod').onchange();
    const count=evaluate('variant().entries.length');assert.equal(count,variant<2?2:7);
    for(let direction=0;direction<8;direction++){
      element('direction').value=String(direction);
      for(const word of element('word').options){
        element('word').value=String(word.value);
        for(let pose=0;pose<count;pose++){
          element('frame').value=String(pose);element('frame').oninput();await redraw();jumpDraws++;
          assert.equal(drawCalls.length,2);
          const ids=JSON.parse(evaluate('JSON.stringify(layers().map(g=>g.graphic_id))'));
          assert.deepEqual(ids,[0x3d5,evaluate(`variant().entries[${pose}].graphic_id`)+direction]);
          const pivot=[];
          for(let index=0;index<2;index++){
            const g=evaluate(`layers()[${index}]`),args=drawCalls[index].slice(1),scale=args[6]/g.rect[2];
            assert.deepEqual(args.slice(0,4),[...g.rect]);assert.equal(args[7],g.rect[3]*scale);
            pivot.push([args[4]+g.anchor[0]*scale,args[5]+g.anchor[1]*scale]);
          }
          assert.deepEqual(pivot[0],pivot[1]);
        }
      }
    }
  }
  element('direction').value='0';element('word').value='5';
  for(const [name,index,pose] of [['ordinary',1,0],['directed',3,3]]){
    element('lod').value=String(index);element('lod').onchange();
    element('frame').value=String(pose);element('frame').oninput();await redraw();
    fs.writeFileSync(path.join(directory,'gallery-jumping_deflection_'+name+'.png'),canvas.toBuffer('image/png'));
  }
  for(const name of ['state6_contact','state6_possession_recovery']){
    element('family').value=name;element('family').onchange();
    for(let variant=0;variant<element('lod').options.length;variant++){
      element('lod').value=String(variant);element('lod').onchange();
      const count=evaluate('variant().entries.length');assert.equal(count,name==='state6_contact'?3:6);
      assert.equal(evaluate('variant().cycle_ticks'),name==='state6_contact'?23:49);
      for(const direction of element('direction').options){
        element('direction').value=String(direction.value);
        for(const word of element('word').options){
          element('word').value=String(word.value);element('overlay').checked=true;
          for(let pose=0;pose<count;pose++){
            element('frame').value=String(pose);element('frame').oninput();await redraw();state6Draws++;
            const ids=JSON.parse(evaluate('JSON.stringify(layers().map(g=>g.graphic_id))'));
            const body=evaluate(`variant().entries[${pose}].graphic_id+Number(direction.value)`);
            if(name==='state6_contact')assert.deepEqual(ids,[body]);
            else assert.deepEqual(ids,[evaluate(`variant().overlay_entries[${pose}]`),body]);
            const pivot=[];
            for(let index=0;index<ids.length;index++){
              const g=evaluate(`layers()[${index}]`),args=drawCalls[index].slice(1),scale=args[6]/g.rect[2];
              assert.deepEqual(args.slice(0,4),[...g.rect]);assert.equal(args[7],g.rect[3]*scale);
              pivot.push([args[4]+g.anchor[0]*scale,args[5]+g.anchor[1]*scale]);
            }
            assert(pivot.every(p=>p[0]===pivot[0][0]&&p[1]===pivot[0][1]));
          }
        }
      }
    }
    element('lod').value='0';element('lod').onchange();element('direction').value=name==='state6_contact'?'4':'0';
    element('word').value='5';element('overlay').checked=true;
    for(const pose of (name==='state6_contact'?[0,2]:[0,2,5])){
      element('frame').value=String(pose);element('frame').oninput();await redraw();
      fs.writeFileSync(path.join(directory,'gallery-'+name+'-'+pose+'.png'),canvas.toBuffer('image/png'));
    }
  }
  // The new1e364 action reuses existing image families. Bind its original
  // selector proof to the actual gallery, including ball-before-body order.
  const approachProofPath='build/pwrgoal/keeper-approach/validation.json';
  const approachProof=JSON.parse(fs.readFileSync(path.join(root,approachProofPath),'utf8'));
  assert.equal(approachProof.passed,true);
  for(const [source,digest] of Object.entries(approachProof.sources_sha256)){
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,source))).digest('hex'),digest);
  }
  let approachSelections=0,approachCalls=0;
  for(const row of approachProof.animation_sequences){
    const name=row.phase==='settlement'?'held_ball':row.context2?'release_recovery':'ready';
    element('family').value=name;element('family').onchange();
    element('lod').value=String(row.LOD===0?0:row.LOD===1?1:2);element('lod').onchange();
    assert.equal(evaluate('variant().sequence_address'),Number(row.E6));
    const [bodyID,bodyWord]=row.ordered_render_calls.at(-1);
    const direction=bodyID-evaluate('variant().entries[0].graphic_id');
    assert(direction>=0&&direction<8);
    element('direction').value=String(direction);element('word').value=String(bodyWord);
    element('overlay').checked=row.phase==='settlement';
    element('frame').value='0';element('frame').oninput();await redraw();
    const ids=JSON.parse(evaluate('JSON.stringify(layers().map(g=>g.graphic_id))'));
    assert.deepEqual(ids,row.ordered_render_calls.map(call=>call[0]));
    assert.equal(drawCalls.length,ids.length);
    const pivots=[];
    for(let i=0;i<ids.length;i++){
      const g=evaluate(`layers()[${i}]`),args=drawCalls[i].slice(1),scale=args[6]/g.rect[2];
      const [expectedID,expectedWord]=row.ordered_render_calls[i];
      assert.deepEqual(JSON.parse(JSON.stringify(g)),JSON.parse(evaluate(`JSON.stringify(data.render_variants['${expectedWord}']['${expectedID}'])`)));
      assert.deepEqual(args.slice(0,4),[...g.rect]);
      pivots.push([args[4]+g.anchor[0]*scale,args[5]+g.anchor[1]*scale]);
    }
    assert(pivots.every(p=>p[0]===pivots[0][0]&&p[1]===pivots[0][1]));
    approachSelections++;approachCalls+=ids.length;
  }
  assert.equal(approachSelections,32);assert.equal(approachCalls,40);
  for(const [label,name] of [['ready','ready'],['arrival','release_recovery'],['standing','standing'],['settling','held_ball']]){
    element('family').value=name;element('family').onchange();
    element('lod').value='1';element('lod').onchange();element('direction').value='4';
    element('word').value='2';element('overlay').checked=name==='held_ball';
    element('frame').value='0';element('frame').oninput();await redraw();
    fs.writeFileSync(path.join(directory,'gallery-approach_'+label+'.png'),canvas.toBuffer('image/png'));
  }
  assert.equal(loaded.size,6);
  const report={passed:true,browser_engine_executed:false,
    method:'Actual offline gallery JavaScript in Node VM, DOM event harness and real @napi-rs/canvas PNG rendering',
    family_count:families.length,family_lod_selections_checked:selections,dive_family_draws_checked:diveDraws,jumping_deflection_draws_checked:jumpDraws,state6_family_draws_checked:state6Draws,
    approach_original_selections_checked:approachSelections,approach_original_sprite_calls_checked:approachCalls,
    input_sha256:Object.fromEntries([approachProofPath,'build/pwrgoal/keeper-animations/index.html','build/pwrgoal/keeper-animations/atlases/atlases.json'].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')])),
    sources_sha256:Object.fromEntries(['scripts/validate_keeper_gallery.cjs','powergoal/keeper_animations.py','powergoal/keeper_gallery.html','powergoal/goal_animations.py'].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')])),
    atlas_files_loaded:[...loaded],
    checks:['all family/LOD selectors','direction selectors','pose navigation','held-ball layer toggle','plain sequence direction restriction','all palette variants','play and pause at original tick durations','deflection shadow at shared ground anchor','deflection recovery plain body','all dive/recovery/carrying variants, directions, render words and first/middle/last poses','original dive shadow, optional ball, body order and native image pivots','all four jumping-deflection tables, every pose, eight directions and four render words; original shadow before body with separate runtime height semantics','all32 original approach/arrival/settling selection rows match exact ID/renderword/layer order and native pivots; four reused route families rendered for direct review'],
    limitations:['Browser layout and browser-specific behavior are not tested by this harness.','Gallery does not reconstruct the original sprite queue or world projection.','Dive composition aligns native image pivots without a world-height trajectory; runtime body/ball and ground-shadow projections are separate.','State6 contact previews show keeper poses only. The six21380 draws belong to another actor with its own world anchor and are covered by the original sequence proof and native client scenes.']};
  report.checks.push('all432 state6 contact and possession-recovery pose/LOD/direction/renderword cases, with exact ball-before-body order and common keeper pivots');
  fs.writeFileSync(path.join(directory,'gallery-validation.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
