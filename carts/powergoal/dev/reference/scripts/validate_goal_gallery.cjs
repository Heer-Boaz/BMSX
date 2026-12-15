/* Execute the actual generated goal pages with native PNG/canvas operations.
 * This verifies source crops, relative pixel deltas and retained queue order;
 * it is not a browser-layout or original F3-camera comparison. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/ai-animations');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const fileHash=file=>hash(fs.readFileSync(file));
function localImage(){return class extends Image{set src(url){super.src=fs.readFileSync(path.resolve(directory,url))}}}
function element(){return{children:[],value:'0',textContent:'',append(...nodes){this.children.push(...nodes)}}}
(async()=>{
  const indexHTML=fs.readFileSync(path.join(directory,'goal-image-index.html'),'utf8');
  const indexData=JSON.parse(fs.readFileSync(path.join(directory,'goal-image-index.json'),'utf8'));
  const rows=element();
  const indexContext=vm.createContext({Image:localImage(),document:{querySelector:()=>rows,createElement:tag=>tag==='canvas'?createCanvas(1,1):element()}});
  vm.runInContext(indexHTML.match(/<script>([\s\S]*)<\/script>/)[1].replace('main();','const ready=main();'),indexContext);
  await vm.runInContext('ready',indexContext);assert.equal(rows.children.length,indexData.rows.length);
  const grouped=new Map();let crops=0;
  for(let i=0;i<indexData.rows.length;i++){
    const record=indexData.rows[i],canvas=rows.children[i].children[2].children[0];
    const g=record.image,r=g.rect;assert.equal(canvas.width,r[2]*2);assert.equal(canvas.height,r[3]*2);
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const native=Buffer.alloc(r[2]*r[3]*4);
    for(let y=0;y<r[3];y++)for(let x=0;x<r[2];x++)for(let c=0;c<4;c++)native[(y*r[2]+x)*4+c]=pixels[(y*2*canvas.width+x*2)*4+c];
    assert.equal(hash(native),g.native_rgba_sha256);crops++;
    if(record.LOD===2||record.LOD==='direct'){
      const group=record.program+(record.program==='scorer_ff04'?' · D5.w='+record.additive_offset:'');
      if(!grouped.has(group))grouped.set(group,[]);
      grouped.get(group).push({record,canvas});
    }
  }
  const rowHeights=[...grouped.values()].map(list=>Math.max(...list.map(item=>item.canvas.height))+64);
  const sheet=createCanvas(1200,100+rowHeights.reduce((sum,height)=>sum+height,0)),sc=sheet.getContext('2d');
  sc.fillStyle='#10221b';sc.fillRect(0,0,sheet.width,sheet.height);sc.fillStyle='#e5efe9';sc.font='22px system-ui';
  sc.fillText('Oorspronkelijke doelpuntposes · echte ROM-tabellen',24,36);
  sc.font='15px system-ui';sc.fillText('LOD 2; richtingindex 0; afzonderlijke poses, geen volledige actorcompositie',24,63);
  let rowIndex=0,y=100;
  for(const [name,list] of grouped){
    const rowHeight=rowHeights[rowIndex++];sc.fillStyle='#e5efe9';sc.font='16px system-ui';sc.fillText(name,24,y+20);
    const positions=[...new Set([0,Math.floor(list.length/2),list.length-1])];
    for(let i=0;i<positions.length;i++){
      const {record,canvas}=list[positions[i]],x=400+i*235;
      sc.imageSmoothingEnabled=false;sc.drawImage(canvas,x,y+8);
      sc.font='13px system-ui';sc.fillText('0x'+record.graphic_id.toString(16)+' / woord '+record.render_word,x,y+rowHeight-22);
    }
    y+=rowHeight;
  }
  const indexPNG='gallery-goal-program-index.png';fs.writeFileSync(path.join(directory,indexPNG),sheet.toBuffer('image/png'));

  const canvas=createCanvas(720,420),elements={'#stage':canvas,'#frame':element(),'#play':element(),'#meta':element()},callbacks=[],calls=[];
  const ctx=canvas.getContext('2d'),draw=ctx.drawImage.bind(ctx);ctx.drawImage=(...args)=>{calls.push(args);return draw(...args)};
  const galleryHTML=fs.readFileSync(path.join(directory,'goal-capture-gallery.html'),'utf8');
  const context=vm.createContext({Image:localImage(),requestAnimationFrame:fn=>callbacks.push(fn),document:{querySelector:selector=>elements[selector]}});
  vm.runInContext(galleryHTML.match(/<script>([\s\S]*)<\/script>/)[1],context);await vm.runInContext('ready',context);
  const evaluate=code=>vm.runInContext(code,context),data=JSON.parse(fs.readFileSync(path.join(directory,'goal-capture-images.json'),'utf8'));
  let requests=0,layered=0,clipped=0;
  for(let frame=0;frame<data.frames.length;frame++){
    calls.length=0;evaluate(`frame=${frame};draw()`);const layers=data.frames[frame].layers;
    assert.equal(calls.length,layers.length);if(!layers.length)clipped++;if(layers.length===2)layered++;
    for(let i=0;i<layers.length;i++){
      const layer=layers[i],g=layer.image,r=g.rect;
      assert.strictEqual(calls[i][0],evaluate(`images[source(data.frames[${frame}].layers[${i}])]`));
      assert.deepEqual(calls[i].slice(1),[...r,360-(g.anchor[0]+layer.pixel_dx)*3,340-(g.anchor[1]+layer.pixel_dy)*3,r[2]*3,r[3]*3]);
      requests++;
    }
  }
  assert.equal(data.frames.length,593);assert.equal(requests,712);assert.equal(layered,240);
  const pngs=[indexPNG];
  for(const [name,index] of [['first',138],['middle',239],['tail',378]]){
    evaluate(`frame=${index};draw()`);const file='gallery-goal-capture-'+name+'.png';
    fs.writeFileSync(path.join(directory,file),canvas.toBuffer('image/png'));pngs.push(file);
  }
  evaluate('frame=0;playing=true;last=1;accumulator=0;animate(18)');assert.equal(evaluate('frame'),1);
  evaluate('playing=false;animate(35)');assert.equal(evaluate('frame'),1);
  const slideCanvas=createCanvas(720,420),slideElements={'#stage':slideCanvas,'#frame':element(),'#example':element(),'#play':element(),'#meta':element()},slideCalls=[];
  const slideCTX=slideCanvas.getContext('2d'),slideDraw=slideCTX.drawImage.bind(slideCTX);
  slideCTX.drawImage=(...args)=>{slideCalls.push(args);return slideDraw(...args)};
  const slideHTML=fs.readFileSync(path.join(directory,'goal-slide-gallery.html'),'utf8');
  const slideContext=vm.createContext({Image:localImage(),requestAnimationFrame:()=>{},document:{querySelector:selector=>slideElements[selector]}});
  vm.runInContext(slideHTML.match(/<script>([\s\S]*)<\/script>/)[1],slideContext);await vm.runInContext('ready',slideContext);
  const slideEval=code=>vm.runInContext(code,slideContext),slideData=JSON.parse(fs.readFileSync(path.join(directory,'goal-slide-images.json'),'utf8'));
  assert.equal(slideData.examples.length,8);let slideRequests=0;
  for(let scenario=0;scenario<8;scenario++){
    const frames=slideData.examples[scenario].frames;assert.equal(frames.length,336);
    for(let frame=0;frame<frames.length;frame++){
      slideCalls.length=0;slideEval(`example=${scenario};frame=${frame};draw()`);assert.equal(slideCalls.length,1);
      const row=frames[frame],g=row.image,r=g.rect;
      assert.strictEqual(slideCalls[0][0],slideEval(`images[source(data.examples[${scenario}].frames[${frame}])]`));
      assert.deepEqual(slideCalls[0].slice(1),[...r,360-g.anchor[0]*3,340-g.anchor[1]*3,r[2]*3,r[3]*3]);
      slideRequests++;
    }
  }
  slideEval('selector.value="3";selector.onchange()');assert.equal(slideEval('example'),3);assert.equal(slideEval('frame'),0);
  slideEval('frame=0;playing=true;last=1;accumulator=0;animate(1+stepMs+0.001)');assert.equal(slideEval('frame'),1);
  slideEval('playing=false;animate(1+2*stepMs)');assert.equal(slideEval('frame'),1);
  const directionHeight=Math.max(...slideData.examples.map(e=>e.frames[109].image.rect[3]))*3;
  const directionRowHeight=directionHeight+100;
  const directions=createCanvas(1440,70+2*directionRowHeight),dc=directions.getContext('2d');dc.fillStyle='#10221b';dc.fillRect(0,0,directions.width,directions.height);
  dc.fillStyle='#e5efe9';dc.font='22px system-ui';dc.fillText('ff04 · acht oorspronkelijke richtingsproeven · pose 5',24,32);
  for(let i=0;i<8;i++){
    const e=slideData.examples[i],row=e.frames[109],g=row.image,r=g.rect,x=(i%4)*360,y=Math.floor(i/4)*directionRowHeight+70;
    dc.imageSmoothingEnabled=false;dc.drawImage(slideEval(`images[source(data.examples[${i}].frames[109])]`),...r,x+(360-r[2]*3)/2,y+40+directionHeight-r[3]*3,r[2]*3,r[3]*3);
    dc.fillStyle='#e5efe9';dc.font='14px system-ui';dc.fillText('proef '+i+' · facing 0x'+e.facing.toString(16),x+18,y+22);
    dc.fillText('beeld 0x'+row.graphic_id.toString(16)+' / woord 0x'+row.render_word.toString(16),x+18,y+directionRowHeight-22);
  }
  const directionsPNG='gallery-goal-slide-directions.png';fs.writeFileSync(path.join(directory,directionsPNG),directions.toBuffer('image/png'));pngs.push(directionsPNG);
  const atlas=JSON.parse(fs.readFileSync(path.join(directory,'atlases/atlases.json'),'utf8'));
  const poseRecords=Array.from({length:12},(_,i)=>atlas.render_variants['3'].graphics[String(0x1375+i)]);
  const poseHeight=Math.max(...poseRecords.map(g=>g.rect[3]))*2;
  const poseWidth=Math.max(240,...poseRecords.map(g=>g.rect[2]*2+30)),poseRowHeight=poseHeight+90;
  const allPoses=createCanvas(poseWidth*6,70+4*poseRowHeight),pc=allPoses.getContext('2d');pc.fillStyle='#10221b';pc.fillRect(0,0,allPoses.width,allPoses.height);
  pc.fillStyle='#e5efe9';pc.font='22px system-ui';pc.fillText('ff04 · alle zes poses · D5-offsets 0/6 en beide spiegelingen',24,32);
  for(let row=0;row<4;row++){
    const offset=(row%2)*6,word=row<2?3:0x8003,y=70+row*poseRowHeight;
    for(let pose=0;pose<6;pose++){
      const id=0x1375+pose+offset,g=atlas.render_variants[String(word)].graphics[String(id)],r=g.rect,x=pose*poseWidth;
      pc.imageSmoothingEnabled=false;pc.drawImage(slideEval(`images['atlases/${g.atlas}']`),...r,x+(poseWidth-r[2]*2)/2,y+40+poseHeight-r[3]*2,r[2]*2,r[3]*2);
      pc.fillStyle='#e5efe9';pc.font='14px system-ui';pc.fillText('pose '+pose+' · D5.w '+offset,x+12,y+20);
      pc.fillText('0x'+id.toString(16)+' / woord 0x'+word.toString(16),x+12,y+poseRowHeight-20);
    }
  }
  const posesPNG='gallery-goal-slide-poses.png';fs.writeFileSync(path.join(directory,posesPNG),allPoses.toBuffer('image/png'));pngs.push(posesPNG);
  const files=['goal-image-index.html','goal-image-index.json','goal-capture-gallery.html','goal-capture-images.json','goal-slide-gallery.html','goal-slide-images.json','goal-sequence-validation.json'];
  const report={passed:true,browser_engine_executed:false,method:'Actual generated index and gallery JavaScript in Node VM with native canvas PNG operations',
    index_native_crops_verified:crops,original_capture_updates_rendered:593,actual_original_sprite_requests_rendered:requests,
    original_two_layer_updates:layered,updates_without_original_sprite_request:clipped,
    original_relative_pixel_offsets_and_queue_order_verified:true,clock_play_pause_verified:true,
    slide_trace_scenarios_rendered:8,slide_updates_rendered:slideRequests,slide_pose_contact_images:24,
    slide_exact_clock_play_pause_and_selector_verified:true,
    images:pngs.map(file=>({file:'build/pwrgoal/ai-animations/'+file,sha256:fileHash(path.join(directory,file))})),
    input_sha256:Object.fromEntries(files.map(file=>['build/pwrgoal/ai-animations/'+file,fileHash(path.join(directory,file))])),
    sources_sha256:{'scripts/validate_goal_gallery.cjs':fileHash(__filename),'powergoal/goal_gallery.html':fileHash(path.join(root,'powergoal/goal_gallery.html')),'powergoal/goal_slide_gallery.html':fileHash(path.join(root,'powergoal/goal_slide_gallery.html'))},
    limitations:['No browser-layout or audible-playback claim.','Native atlas crops use a fixed captured palette and a fixed pivot; the F3 scaler, moving camera and full priority queue are not reconstructed by this gallery.','Individual program-index poses are not a composite of their separate underlay and offset requests.','The ff04/ffbc gallery binds original-instruction fixture traces, not a natural MAME capture; original approach and subsequent formation remain in the complete linked actor proof.']};
  fs.writeFileSync(path.join(directory,'goal-gallery-validation.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1});
