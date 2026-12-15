/* Focused literalROM/decodedRGBA/mirror and shippedgallery JS execution.
 * Nativecanvas proves drawingarguments/pixels; no browserlayout claim. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),atlas=path.join(root,'build/pwrgoal/ai-animations/atlases');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const rom=fs.readFileSync(path.join(root,'build/pwrgoal/regions/maincpu.bin'));
assert.equal(hash(rom),'3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d');
const manifest=JSON.parse(fs.readFileSync(path.join(atlas,'atlases.json')));
const words=(a,n)=>Array.from({length:n},(_,i)=>rom.readUInt16BE(a+i*2));
function originalIDs(family){
 if(family==='front-ball')return[...new Set(words(0x31c4a,4).flatMap(b=>Array.from({length:32},(_,i)=>b+i)))].sort((a,b)=>a-b);
 return[...new Set([...words(0x717a,6).flatMap(b=>Array.from({length:24},(_,i)=>b+i)),...words(0x7186,6).flatMap(b=>Array.from({length:24},(_,i)=>b+i)),...words(0x7384,3).flatMap(b=>Array.from({length:8},(_,i)=>b+i)),...words(0x7438,3).flatMap(b=>Array.from({length:30},(_,i)=>b+i))])].sort((a,b)=>a-b);
}
async function review(family){
 const directory=path.join(root,'build/pwrgoal',family),meta=JSON.parse(fs.readFileSync(path.join(directory,'animations.json')));
 const ids=originalIDs(family);assert.deepEqual(meta.graphic_ids,ids);
 const html=fs.readFileSync(path.join(directory,'gallery.html'),'utf8'),script=html.match(/<script>([\s\S]*)<\/script>/)[1];
 const canvas=createCanvas(1920,1500),ctx=canvas.getContext('2d'),realDraw=ctx.drawImage.bind(ctx),draws=[],loaded=new Set(),elements={};
 ctx.drawImage=(...args)=>{draws.push(args);return realDraw(...args)};
 function element(id){return elements[id]||=( {value:'',textContent:'',options:[],add(option){this.options.push(option);if(this.options.length===1)this.value=String(option.value)}} )}
 class LocalImage extends Image{set src(url){loaded.add(url);super.src=fs.readFileSync(path.join(directory,url))}}
 const context=vm.createContext({console,Image:LocalImage,Option:function(text,value){this.text=text;this.value=String(value)},document:{querySelector:s=>s==='#stage'?canvas:element(s.slice(1))}});
 const evaluate=s=>vm.runInContext(s,context);evaluate(script.replace('Promise.all(manifest','globalThis.ready=Promise.all(manifest'));await context.ready;
 assert.deepEqual(JSON.parse(evaluate('JSON.stringify(meta)')),meta);
 const gallery=JSON.parse(evaluate('JSON.stringify(manifest)')),rgba=new Map();let crops=0,mirrors=0,selections=0,bounds=0,bodyDraws=0,shadowDraws=0,overlayDraws=0;const sheets={};
 for(const word of meta.render_words)for(const id of ids){
  const record=gallery.render_variants[word].graphics[id],global=manifest.render_variants[word].graphics[id];assert(record&&global);
  for(const name of ['graphic_id','render_word','anchor','native_rgba_sha256'])assert.deepEqual(record[name],global[name]);assert.deepEqual(record.rect.slice(2),global.rect.slice(2));
  const[x,y,w,h]=record.rect,single=createCanvas(w,h),draw=single.getContext('2d');draw.drawImage(evaluate(`images[${JSON.stringify(record.atlas)}]`),x,y,w,h,0,0,w,h);
  const bytes=Buffer.from(draw.getImageData(0,0,w,h).data);assert.equal(hash(bytes),record.native_rgba_sha256,`ExactRGBA ${family}/${word}/${id}`);rgba.set(`${word}/${id}`,bytes);crops++;
 }
 if(family==='front-ball')for(const word of [0,3,6])for(const id of ids){
  const a=gallery.render_variants[word].graphics[id],b=gallery.render_variants[word|0x8000].graphics[id];const[,,w,h]=a.rect;
  assert.deepEqual(b.rect.slice(2),[w,h]);assert.equal(a.anchor[0]+b.anchor[0],w);assert.equal(a.anchor[1],b.anchor[1]);
  const x=rgba.get(`${word}/${id}`),y=rgba.get(`${word|0x8000}/${id}`);
  for(let row=0;row<h;row++)for(let col=0;col<w;col++)assert.equal(x.readUInt32LE((row*w+col)*4),y.readUInt32LE((row*w+w-1-col)*4));mirrors++;
 }
 const shadow=gallery.render_variants[0].graphics[0x3d5],globalShadow=manifest.render_variants[0].graphics[0x3d5];
 assert.deepEqual(shadow.anchor,globalShadow.anchor);assert.equal(shadow.native_rgba_sha256,globalShadow.native_rgba_sha256);
 const shadowCanvas=createCanvas(shadow.rect[2],shadow.rect[3]),sc=shadowCanvas.getContext('2d');sc.drawImage(evaluate(`images[${JSON.stringify(shadow.atlas)}]`),...shadow.rect,0,0,shadow.rect[2],shadow.rect[3]);assert.equal(hash(Buffer.from(sc.getImageData(0,0,shadowCanvas.width,shadowCanvas.height).data)),globalShadow.native_rgba_sha256);
 for(const g of meta.groups)for(let detail=0;detail<g.bases.length;detail++)for(const word of meta.render_words){
  element('group').value=g.key;element('detail').value=String(detail);element('word').value=String(word);draws.length=0;evaluate('draw()');
  let at=0;for(let row=0;row<g.rows;row++)for(let col=0;col<g.cols;col++){
   const id=g.bases[detail]+row*g.pose_stride+col*g.direction_stride,x=(col+.5)*1920/g.cols,y=160+row*350,scale=1.5;
   const layers=[...(g.shadow?[[0x3d5,0,'shadow']]:[]),[id,word,'body'],...(g.overlay?[[id+g.overlay,word,'overlay']]:[])];
   for(const[gid,rword,kind]of layers){
    const record=gallery.render_variants[rword].graphics[gid],actual=draws[at++].slice(1);
    assert.deepEqual(actual,[...record.rect,x-record.anchor[0]*scale,y-record.anchor[1]*scale,record.rect[2]*scale,record.rect[3]*scale]);
    const[left,top,width,height]=actual.slice(4);assert(left>=col*1920/g.cols+10&&left+width<=(col+1)*1920/g.cols-10,`column ${family}/${g.key}/${gid}`);
    assert(top>=row*350+10&&top+height<=row*350+270,`row/label ${family}/${g.key}/${gid}`);bounds++;
    if(kind==='body')bodyDraws++;else if(kind==='shadow')shadowDraws++;else overlayDraws++;
   }
  }
  assert.equal(at,draws.length);selections++;
  const save=family==='front-ball'?[0,3].includes(detail)&&[3,0x8003].includes(word):g.key==='alternate'?detail===0:[0,2].includes(detail);
  if(save){const file=`review-${g.key}-detail${detail}-word${word.toString(16).padStart(4,'0')}.png`,bytes=canvas.toBuffer('image/png');fs.writeFileSync(path.join(directory,file),bytes);sheets[file]=hash(bytes)}
 }
 const sources=['scripts/review_m16_reaction_assets.cjs','powergoal/m16_reaction_animations.py',`build/pwrgoal/${family}/gallery.html`,`build/pwrgoal/${family}/animations.json`,'build/pwrgoal/ai-animations/atlases/atlases.json'];
 const report={passed:true,method:'Actual shippedgalleryJavaScript with nativecanvas, independentROMIDenumeration, decodedRGBAcrops and exactmirror/anchor comparisons. No browserengine/layout claim.',program_sha256:hash(rom),distinct_graphic_ids:ids.length,render_words:meta.render_words,rgba_crops_checked:crops,exact_mirror_pairs_checked:mirrors,small_shadow_png_hash_matches_original:true,gallery_selections:selections,gallery_body_draws:bodyDraws,gallery_shadow_draws:shadowDraws,gallery_overlay_draws:overlayDraws,uncropped_cell_draws_checked:bounds,atlas_files_loaded:loaded.size,loaded_atlas_decoded_rgba_bytes:gallery.atlases.reduce((n,p)=>n+p.width*p.height*4,0),contact_sheets:sheets,source_sha256:Object.fromEntries(sources.map(name=>[name,hash(fs.readFileSync(path.join(root,name)))])),original_instruction_cases_added:0,scope:'Everyfamily pose/direction/table/renderword. Staticnativeanchors and layeredimages; timing,heighttrajectory, sound and originalF3wholeframe remain in separatecore/capture evidence.'};
 fs.writeFileSync(path.join(directory,'asset-review-validation.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({family,rgba_crops_checked:crops,mirror_pairs:mirrors,gallery_selections:selections,sheets:Object.keys(sheets)}));
}
async function main(){await review('official-contact');await review('front-ball')}
main().catch(e=>{console.error(e);process.exitCode=1});
