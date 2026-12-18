/* Independent ROM table enumeration, native-canvas crops/mirrors/anchors,
 * and execution of the actual shipped gallery script. No browser layout claim. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const{createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/m18-assets'),atlas=path.join(root,'build/pwrgoal/ai-animations/atlases');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function main(){
 const rom=fs.readFileSync(path.join(root,'build/pwrgoal/regions/maincpu.bin'));assert.equal(hash(rom),'3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d');
 const manifest=JSON.parse(fs.readFileSync(path.join(atlas,'atlases.json'))),meta=JSON.parse(fs.readFileSync(path.join(directory,'animations.json')));
 const words=(a,n)=>Array.from({length:n},(_,i)=>rom.readUInt16BE(a+i*2));
 const rel=a=>a+rom.readInt16BE(a),subsequences=new Set(),typedPrograms=[];
 // Independent structural check: one intro, N counted callback subsequences,
 // a callback-relative word, then one special control-marker subsequence.
 for(let i=0;i<4;i++){
  const pointer=rom.readUInt32BE(0xfdf8+i*4),counter=rom.readUInt16BE(pointer),reads=[];let cursor=pointer+2;
  for(let n=0;n<counter+1;n++,cursor+=2){const target=rel(cursor);assert([0xfd54,0xfd5a,0xfd6c].includes(target));subsequences.add(target);reads.push({address:cursor,word:rom.readUInt16BE(cursor),target,role:'subsequence'})}
  assert.equal(rel(cursor),0xfeb6);reads.push({address:cursor,word:rom.readUInt16BE(cursor),target:rel(cursor),role:'callback'});cursor+=2;
  assert.equal(rel(cursor),0xfd7e);reads.push({address:cursor,word:rom.readUInt16BE(cursor),target:rel(cursor),role:'subsequence'});cursor+=2;
  assert.equal(cursor,i<3?rom.readUInt32BE(0xfdfc+i*4):0xfdf8);
  assert.deepEqual(meta.fe08_tables.programs[i].relative_reads,reads);typedPrograms.push({pointer,counter,relative_reads:reads.length});
 }
 assert.equal(rom.readUInt16BE(0xfd7e),0x8000); // SUBQ.W overflow takes control path; it is not a pose.
 function posePairs(address){const result=[];for(let i=0;i<32;i++,address+=4){const duration=rom.readUInt16BE(address);if(!duration)return result;result.push({address:address+2,pose:rom.readUInt16BE(address+2)})}throw Error('unterminated sequence')}
 const mainPairs=[...subsequences].flatMap(posePairs),fallbackPairs=posePairs(0xfc86),nearPoses=words(0x161a8,4);
 assert.deepEqual([...new Set(mainPairs.map(p=>p.pose))].sort(),[0,1,2]);assert.deepEqual(fallbackPairs.map(p=>p.pose),[0,1,2,3]);
 for(const p of meta.fe08_tables.programs){
  for(const run of p.draw_runs){const allowed=run.phase==='fe08'?mainPairs:fallbackPairs;assert(allowed.some(pair=>pair.address===run.pose_address&&pair.pose===run.pose));assert(run.draw_count>0)}
  assert.equal(p.callbacks.filter(c=>c.callback===0xfe9c).length,p.initial_counter);assert.equal(p.callbacks.filter(c=>c.callback===0xfeb6).length,1);assert.equal(p.callbacks.filter(c=>c.callback===0xfd40).length,1);
 }
 const ids=[...new Set([
  ...words(0x1613a,4).flatMap(b=>nearPoses.flatMap(p=>[b+p,b+p+3])),
  ...words(0xfd4e,3).flatMap(b=>mainPairs.flatMap(p=>[b+p.pose,b+p.pose+3])),
  ...words(0xfc56,3).flatMap(b=>fallbackPairs.flatMap(p=>[b+p.pose,b+p.pose+4]))
 ])].sort((a,b)=>a-b);assert.deepEqual(meta.graphic_ids,ids);assert.equal(ids.length,32);
 const html=fs.readFileSync(path.join(directory,'gallery.html'),'utf8'),script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 const canvas=createCanvas(1920,700),ctx=canvas.getContext('2d'),realDraw=ctx.drawImage.bind(ctx),draws=[],loaded=new Set(),elements={};
 ctx.drawImage=(...args)=>{draws.push(args);return realDraw(...args)};
 function element(id){return elements[id]||=({value:'',textContent:'',options:[],set innerHTML(v){assert.equal(v,'');this.options=[];this.value=''},add(option){this.options.push(option);if(this.options.length===1)this.value=String(option.value)}})}
 class LocalImage extends Image{set src(url){loaded.add(url);super.src=fs.readFileSync(path.join(directory,url))}}
 const context=vm.createContext({console,Image:LocalImage,Option:function(text,value){this.text=text;this.value=String(value)},document:{querySelector:s=>s==='#stage'?canvas:element(s.slice(1))}}),evaluate=s=>vm.runInContext(s,context);
 evaluate(script.replace('Promise.all(manifest','globalThis.ready=Promise.all(manifest'));await context.ready;
 assert.deepEqual(JSON.parse(evaluate('JSON.stringify(meta)')),meta);
 const gallery=JSON.parse(evaluate('JSON.stringify(manifest)')),rgba=new Map();let crops=0,mirrors=0,selections=0,bounds=0;const sheets={};
 for(const word of meta.render_words)for(const id of ids){
  const record=gallery.render_variants[word].graphics[id],global=manifest.render_variants[word].graphics[id];assert(record&&global);
  for(const name of['graphic_id','render_word','anchor','native_rgba_sha256','record_address','tile_list_address','tile_ids'])assert.deepEqual(record[name],global[name]);assert.deepEqual(record.rect.slice(2),global.rect.slice(2));
  const[x,y,w,h]=record.rect,single=createCanvas(w,h),draw=single.getContext('2d');draw.drawImage(evaluate(`images[${JSON.stringify(record.atlas)}]`),x,y,w,h,0,0,w,h);
  const bytes=Buffer.from(draw.getImageData(0,0,w,h).data);assert.equal(hash(bytes),record.native_rgba_sha256,`ExactRGBA ${word}/${id}`);rgba.set(`${word}/${id}`,bytes);crops++;
 }
 for(const word of[0,3,6])for(const id of ids){
  const a=gallery.render_variants[word].graphics[id],b=gallery.render_variants[word|0x8000].graphics[id],[,,w,h]=a.rect;
  assert.deepEqual(b.rect.slice(2),[w,h]);assert.equal(a.anchor[0]+b.anchor[0],w);assert.equal(a.anchor[1],b.anchor[1]);
  const x=rgba.get(`${word}/${id}`),y=rgba.get(`${word|0x8000}/${id}`);
  for(let row=0;row<h;row++)for(let col=0;col<w;col++)assert.equal(x.readUInt32LE((row*w+col)*4),y.readUInt32LE((row*w+w-1-col)*4));mirrors++;
 }
 for(const g of meta.groups)for(let detail=0;detail<g.bases.length;detail++)for(const word of meta.render_words){
  element('group').value=g.key;element('detail').value=String(detail);element('word').value=String(word);draws.length=0;evaluate('draw()');let at=0;
  for(let i=0;i<g.poses.length;i++){
   const row=Math.floor(i/g.cols),col=i%g.cols,id=g.bases[detail]+g.poses[i],x=(col+.5)*1920/g.cols,y=180+row*350,scale=1.5;
   const record=gallery.render_variants[word].graphics[id],actual=draws[at++].slice(1);assert.deepEqual(actual,[...record.rect,x-record.anchor[0]*scale,y-record.anchor[1]*scale,record.rect[2]*scale,record.rect[3]*scale]);
   const[left,top,width,height]=actual.slice(4);assert(left>=col*1920/g.cols+10&&left+width<=(col+1)*1920/g.cols-10,`column ${g.key}/${id}`);assert(top>=row*350+10&&top+height<=row*350+270,`row/label ${g.key}/${id}`);bounds++;
  }
  assert.equal(at,draws.length);selections++;
  if((g.key==='near16142'?[0,2,3].includes(detail):detail===2)&&[3,0x8003].includes(word)){
   const file=`review-${g.key}-slot${detail}-word${word.toString(16).padStart(4,'0')}.png`,bytes=canvas.toBuffer('image/png');fs.writeFileSync(path.join(directory,file),bytes);sheets[file]=hash(bytes)
  }
 }
 const sourcePaths=['scripts/review_m18_assets.cjs','powergoal/m18_animations.py'];
 const inputPaths=['build/pwrgoal/regions/maincpu.bin','build/pwrgoal/m18-assets/gallery.html','build/pwrgoal/m18-assets/animations.json','build/pwrgoal/ai-animations/atlases/atlases.json'];
 const report={passed:true,method:'Actual shipped gallery JavaScript with native canvas; independent structural ROM program parsing; decoded RGBA crops and exact mirror/anchor comparisons. No browser engine/layout claim.',
  distinct_graphic_ids:ids.length,typed_fe08_programs:typedPrograms,fd7e_control_marker_excluded:true,render_words:meta.render_words,rgba_crops_checked:crops,exact_mirror_pairs_checked:mirrors,gallery_selections:selections,gallery_body_draws:bounds,gallery_shadow_draws:0,gallery_overlay_draws:0,uncropped_cell_draws_checked:bounds,atlas_files_loaded:loaded.size,loaded_atlas_decoded_rgba_bytes:gallery.atlases.reduce((n,p)=>n+p.width*p.height*4,0),contact_sheets:sheets,
  source_sha256:Object.fromEntries(sourcePaths.map(name=>[name,hash(fs.readFileSync(path.join(root,name)))])),input_sha256:Object.fromEntries(inputPaths.map(name=>[name,hash(fs.readFileSync(path.join(root,name)))])),original_instruction_cases_added:0,scope:meta.gallery_layer_contract};
 fs.writeFileSync(path.join(directory,'asset-review-validation.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({crops,mirrors,selections,sheets:Object.keys(sheets)}));
}
main().catch(e=>{console.error(e);process.exitCode=1});
