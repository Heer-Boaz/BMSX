/* Independent ROM enumeration and actual gallery JavaScript with native canvas.
 * Uses existing canonical PNGs; writes only M19 report/contact sheets. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const{createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/m19-assets'),atlas=path.join(root,'build/pwrgoal/keeper-animations/atlases');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 const rom=fs.readFileSync(path.join(root,'build/pwrgoal/regions/maincpu.bin')),meta=JSON.parse(fs.readFileSync(path.join(directory,'inventory.json'))),full=JSON.parse(fs.readFileSync(path.join(atlas,'atlases.json')));
 assert.equal(hash(rom),meta.program_sha256);
 const bodyIds=new Set(),overlayIds=new Set(),required=[];
 for(let lod=0;lod<3;lod++){
  const p=lod===0?0x21f34:0x21f44,v=meta.keeper.variants[lod];assert.equal(v.sequence_address,p);
  for(let pose=0;pose<3;pose++){
   const duration=rom.readUInt16BE(p+pose*4),base=rom.readUInt16BE(p+pose*4+2),ball=rom.readUInt16BE(0x226f2+pose*2);
   assert.equal(v.entries[pose].countdown,duration);assert.equal(v.entries[pose].ticks,duration+1);assert.equal(v.entries[pose].graphic_id,base);assert.equal(v.overlay_entries[pose],ball);
   for(let direction=0;direction<8;direction++){bodyIds.add(base+direction);overlayIds.add(ball+direction)}
  }
  assert.equal(rom.readUInt32BE(p+12),0xffffffff);
 }
 assert.deepEqual([...bodyIds].sort((a,b)=>a-b),meta.keeper.body_graphic_ids);assert.deepEqual([...overlayIds].sort((a,b)=>a-b),meta.keeper.overlay_graphic_ids);
 assert.deepEqual(meta.keeper.height_words,Array.from({length:24},(_,i)=>rom.readUInt16BE(0x227e6+2*i)));assert.equal(meta.keeper.counter24_read.word,rom.readUInt16BE(0x22816));assert.equal(meta.keeper.counter24_read.word,14);
 for(const w of[2,5,49,50])for(const id of bodyIds)required.push([w,id]);for(const id of[...overlayIds,0x3d5])required.push([0,id]);assert.equal(required.length,217);
 for(const a of meta.announcements){const entry=0x820a+a.id*2,record=entry+rom.readInt16BE(entry);assert.equal(a.record,record);assert.equal(a.sound_word,rom.readUInt16BE(record));assert.equal(a.lines.length,rom.readUInt16BE(record+2)+1);let cursor=record+4;for(const line of a.lines){const end=cursor+rom.readInt16BE(cursor);assert.equal(line.first,cursor+3);assert.equal(line.last,end);assert.equal(line.ascii,rom.subarray(cursor+3,end+1).toString('ascii'));cursor=(end+3)&~1}assert.equal(a.record_hex,rom.subarray(record,cursor).toString('hex'))}
 const canvas=createCanvas(1920,960),ctx=canvas.getContext('2d'),realDraw=ctx.drawImage.bind(ctx),draws=[],loaded=new Set(),elements={};ctx.drawImage=(...args)=>{draws.push(args);return realDraw(...args)};
 function element(id){return elements[id]||=({value:'',textContent:'',options:[],add(option){this.options.push(option);if(this.options.length===1)this.value=String(option.value)}})}
 class LocalImage extends Image{set src(url){loaded.add(url);super.src=fs.readFileSync(path.join(directory,url))}}
 const html=fs.readFileSync(path.join(directory,'gallery.html'),'utf8'),script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 const context=vm.createContext({console,Image:LocalImage,Option:function(text,value){this.text=text;this.value=String(value)},document:{querySelector:s=>s==='#stage'?canvas:element(s.slice(1))}}),evaluate=s=>vm.runInContext(s,context);
 evaluate(script.replace('Promise.all(manifest','globalThis.ready=Promise.all(manifest'));await context.ready;
 const gallery=JSON.parse(evaluate('JSON.stringify(manifest)'));assert.deepEqual(JSON.parse(evaluate('JSON.stringify(meta)')),meta);
 let crops=0,anchors=0,drawChecks=0,selections=0,shadowDraws=0,overlayDraws=0,bodyDraws=0;const sheets={};
 for(const[word,id]of required){
  const g=gallery.render_variants[word].graphics[id],f=full.render_variants[word].graphics[id];assert.deepEqual(g,f);
  const[x,y,w,h]=g.rect,crop=createCanvas(w,h),c=crop.getContext('2d');c.drawImage(evaluate(`images[${JSON.stringify(g.atlas)}]`),x,y,w,h,0,0,w,h);assert.equal(hash(Buffer.from(c.getImageData(0,0,w,h).data)),g.native_rgba_sha256);crops++;
  const a=0x80000+id*8,control=rom.readUInt16BE(a),ox=rom.readInt8(a+2),oy=rom.readInt8(a+3),flipX=!!((control^word)&0x8000),flipY=!!((control^word)&0x4000);
  // screen_flip=true: anchor=(offset+dimension), unless the composite flips.
  assert.deepEqual(g.anchor,[flipX?-ox:ox+w,flipY?-oy:oy+h]);anchors++;
 }
 for(let lod=0;lod<3;lod++)for(const word of[2,5,49,50])for(const overlay of[0,1]){
  element('lod').value=String(lod);element('word').value=String(word);element('overlay').value=String(overlay);draws.length=0;evaluate('draw()');let at=0;
  for(let pose=0;pose<3;pose++)for(let direction=0;direction<8;direction++){
   const v=meta.keeper.variants[lod],x=120+direction*240,y=185+pose*320,scale=1.3,layers=[[0,0x3d5]];
   shadowDraws++;if(overlay){layers.push([0,v.overlay_entries[pose]+direction]);overlayDraws++}layers.push([word,v.entries[pose].graphic_id+direction]);bodyDraws++;
   for(const[w,id]of layers){const g=gallery.render_variants[w].graphics[id],expected=[...g.rect,x-g.anchor[0]*scale,y-g.anchor[1]*scale,g.rect[2]*scale,g.rect[3]*scale],actual=draws[at++].slice(1);assert.deepEqual(actual,expected);const[left,top,width,height]=actual.slice(4);assert(left>=direction*240+8&&left+width<=(direction+1)*240-8);assert(top>=pose*320+8&&top+height<=pose*320+272);drawChecks++}
  }
  assert.equal(draws.length,at);selections++;
  if((lod===0||lod===2)&&word===5){const file=`review-lod${lod}-overlay${overlay}.png`,bytes=canvas.toBuffer('image/png');fs.writeFileSync(path.join(directory,file),bytes);sheets[file]=hash(bytes)}
 }
 let wavs=0;const sounds=[];for(const item of meta.sounds){const cmd=item.command,bytes=Buffer.from(cmd.record_hex,'hex');assert.deepEqual(rom.subarray(cmd.record_address,cmd.record_address+bytes.length),bytes);for(const clip of item.auditions){const bytes=fs.readFileSync(path.join(root,'build/pwrgoal/audio',clip.preview));assert.equal(hash(bytes),clip.preview_sha256);assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WAVE');wavs++}sounds.push({sound_id:item.sound_id,kind:cmd.kind,controlled_auditions:item.auditions.length})}
 const sourcePaths=['scripts/review_m19_assets.cjs','powergoal/m19_animations.py'],inputPaths=['build/pwrgoal/regions/maincpu.bin','build/pwrgoal/m19-assets/gallery.html','build/pwrgoal/m19-assets/inventory.json','build/pwrgoal/keeper-animations/atlases/atlases.json','build/pwrgoal/audio/audio-assets.json','build/pwrgoal/audio/sound-commands.json'];
 const report={passed:true,method:'Independent ROM table/announcement reads; actual gallery JavaScript with native canvas; exact canonical RGBA crops, original anchor formulas and ordered layer arguments. No browser-engine/layout or original full-frame claim.',rgba_crops_checked:crops,original_rom_anchors_checked:anchors,gallery_selections:selections,gallery_layer_draws_checked:drawChecks,body_draws:bodyDraws,shadow_draws:shadowDraws,overlay_draws:overlayDraws,atlas_files_loaded:loaded.size,exact_wav_files_checked:wavs,sound_inventory:sounds,announcement_records_checked:meta.announcements.length,contact_sheets:sheets,source_sha256:Object.fromEntries(sourcePaths.map(p=>[p,hash(fs.readFileSync(path.join(root,p)))])),input_sha256:Object.fromEntries(inputPaths.map(p=>[p,hash(fs.readFileSync(path.join(root,p)))])),original_instruction_cases_added:0,scope:meta.gallery_scope};
 fs.writeFileSync(path.join(directory,'asset-review-validation.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({crops,anchors,selections,drawChecks,wavs,sheets:Object.keys(sheets)}));
}
main().catch(e=>{console.error(e);process.exitCode=1});
