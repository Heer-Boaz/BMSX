/* Focused original-table/atlas/mirror and actual gallery-script checks.
 * Uses the installed native canvas, not a browser-layout emulation claim.
 * Human visual findings belong to the separate visual-review.json receipt. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const {createCanvas,Image}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),directory=path.join(root,'build/pwrgoal/field-action');
const atlasDir=path.join(root,'build/pwrgoal/ai-animations/atlases');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const rom=fs.readFileSync(path.join(root,'build/pwrgoal/regions/maincpu.bin'));
assert.equal(hash(rom),'3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d');
const meta=JSON.parse(fs.readFileSync(path.join(directory,'animations.json')));
const manifest=JSON.parse(fs.readFileSync(path.join(atlasDir,'atlases.json')));
const directions=Array.from({length:8},(_,i)=>rom.readUInt16BE(0x32996+i*2));
const bases=Array.from({length:6},(_,i)=>rom.readUInt16BE(0x329a6+i*2));
assert.deepEqual(meta.direction_offsets,directions);assert.deepEqual(meta.bases,bases);
const ids=[...new Set(bases.flatMap(base=>directions.flatMap(d=>[base+d,base+d+1,base+d+2])))].sort((a,b)=>a-b);
assert.deepEqual(meta.graphic_ids,ids);assert.equal(ids.length,54);
const html=fs.readFileSync(path.join(directory,'gallery.html'),'utf8');
const script=html.match(/<script>([\s\S]*)<\/script>/)[1];
const dimensions=html.match(/<canvas id="stage" width="(\d+)" height="(\d+)"/);
const canvas=createCanvas(Number(dimensions[1]),Number(dimensions[2])),ctx=canvas.getContext('2d');
const realDraw=ctx.drawImage.bind(ctx),draws=[],loaded=new Set(),elements={};
ctx.drawImage=(...args)=>{draws.push(args);return realDraw(...args)};
function element(id){return elements[id] ||= {value:'',textContent:'',options:[],
  add(option){this.options.push(option);if(this.options.length===1)this.value=String(option.value)}}}
class LocalImage extends Image{set src(url){loaded.add(url);super.src=fs.readFileSync(path.join(directory,url))}}
const context=vm.createContext({console,Image:LocalImage,Option:function(text,value){this.text=text;this.value=String(value)},
  document:{querySelector:s=>s==='#stage'?canvas:element(s.slice(1))}});
const evaluate=source=>vm.runInContext(source,context);
async function main(){
  evaluate(script.replace('Promise.all(manifest','globalThis.ready=Promise.all(manifest'));
  await context.ready;
  assert.deepEqual(JSON.parse(evaluate('JSON.stringify(meta)')),meta);
  const galleryManifest=JSON.parse(evaluate('JSON.stringify(manifest)'));
  for(const word of meta.render_words)for(const id of ids)assert.deepEqual(galleryManifest.render_variants[word].graphics[id],manifest.render_variants[word].graphics[id]);
  const galleryShadow=galleryManifest.render_variants[0].graphics[0x3d5],originalShadow=manifest.render_variants[0].graphics[0x3d5];
  for(const name of ['graphic_id','render_word','anchor','native_rgba_sha256'])assert.deepEqual(galleryShadow[name],originalShadow[name]);
  assert.deepEqual(galleryShadow.rect.slice(2),originalShadow.rect.slice(2));
  const shadowCanvas=createCanvas(galleryShadow.rect[2],galleryShadow.rect[3]),shadowContext=shadowCanvas.getContext('2d');
  shadowContext.drawImage(evaluate(`images[${JSON.stringify(galleryShadow.atlas)}]`),...galleryShadow.rect,0,0,galleryShadow.rect[2],galleryShadow.rect[3]);
  assert.equal(hash(Buffer.from(shadowContext.getImageData(0,0,shadowCanvas.width,shadowCanvas.height).data)),originalShadow.native_rgba_sha256);
  const needed=new Set(Object.values(galleryManifest.render_variants).flatMap(v=>Object.values(v.graphics).map(g=>g.atlas)));
  assert.deepEqual([...needed].sort(),galleryManifest.atlases.map(p=>p.file).sort());
  const imageCache=new Map(),rgbaCache=new Map();let cropChecks=0,mirrorChecks=0;
  for(const word of meta.render_words)for(const id of ids){
    const record=manifest.render_variants[word].graphics[id];assert(record);
    if(!imageCache.has(record.atlas))imageCache.set(record.atlas,evaluate(`images[${JSON.stringify(record.atlas)}]`));
    const [x,y,w,h]=record.rect,single=createCanvas(w,h),draw=single.getContext('2d');
    draw.drawImage(imageCache.get(record.atlas),x,y,w,h,0,0,w,h);
    const bytes=Buffer.from(draw.getImageData(0,0,w,h).data);
    assert.equal(hash(bytes),record.native_rgba_sha256,`Exact RGBA ${word}/${id}`);
    rgbaCache.set(`${word}/${id}`,bytes);cropChecks++;
  }
  for(const word of [0,3,6])for(const id of ids){
    const normal=manifest.render_variants[word].graphics[id],mirror=manifest.render_variants[word|0x8000].graphics[id];
    const width=normal.rect[2],height=normal.rect[3];assert.deepEqual(mirror.rect.slice(2),[width,height]);
    assert.equal(normal.anchor[0]+mirror.anchor[0],width);assert.equal(normal.anchor[1],mirror.anchor[1]);
    const a=rgbaCache.get(`${word}/${id}`),b=rgbaCache.get(`${word|0x8000}/${id}`);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)assert.equal(a.readUInt32LE((y*width+x)*4),b.readUInt32LE((y*width+width-1-x)*4));
    mirrorChecks++;
  }
  let selections=0,bodyDraws=0,shadowDraws=0,cellBoundsChecks=0;const sheets={};
  for(let detail=0;detail<6;detail++)for(const word of meta.render_words){
    element('detail').value=String(detail);element('word').value=String(word);draws.length=0;evaluate('draw()');assert.equal(draws.length,48);
    for(let pose=0;pose<3;pose++)for(let direction=0;direction<8;direction++){
      const position=(pose*8+direction)*2,id=bases[detail]+directions[direction]+pose;
      const x=120+direction*240,y=120+pose*250,scale=1.5;
      for(const [offset,gid,rword] of [[0,0x3d5,0],[1,id,word]]){
        const record=galleryManifest.render_variants[rword].graphics[gid],actual=draws[position+offset].slice(1);
        assert.deepEqual(actual,[...record.rect,x-record.anchor[0]*scale,y-record.anchor[1]*scale,record.rect[2]*scale,record.rect[3]*scale]);
        const [left,top,width,height]=actual.slice(4);
        assert(left>=direction*240+10&&left+width<=(direction+1)*240-10,'Whole image inside its own column');
        assert(top>=pose*250+10&&top+height<=pose*250+200,'Whole image above its labels and inside its own row');
        cellBoundsChecks++;
      }
      bodyDraws++;shadowDraws++;
    }
    selections++;
    if([0,2,5].includes(detail)&&[3,0x8003].includes(word)){
      const file=`review-detail${detail}-word${word.toString(16).padStart(4,'0')}.png`,bytes=canvas.toBuffer('image/png');
      fs.writeFileSync(path.join(directory,file),bytes);sheets[file]=hash(bytes);
    }
  }
  const sources=['scripts/review_field_action_assets.cjs','powergoal/field_action_animations.py',
    'build/pwrgoal/field-action/gallery.html','build/pwrgoal/field-action/animations.json',
    'build/pwrgoal/ai-animations/atlases/atlases.json'];
  const report={passed:true,method:'Actual shipped gallery JavaScript with native canvas and decoded PNGs; original ROM table checks; exact RGBA crop hashes and independent horizontal mirror/anchor checks.',
    program_sha256:hash(rom),distinct_graphic_ids:ids.length,render_words:meta.render_words,rgba_crops_checked:cropChecks,
    exact_mirror_pairs_checked:mirrorChecks,small_shadow_png_hash_matches_original:true,gallery_selections:selections,gallery_body_draws:bodyDraws,gallery_shadow_draws:shadowDraws,uncropped_cell_draws_checked:cellBoundsChecks,
    atlas_files_loaded:loaded.size,loaded_atlas_decoded_rgba_bytes:galleryManifest.atlases.reduce((n,p)=>n+p.width*p.height*4,0),contact_sheets:sheets,source_sha256:Object.fromEntries(sources.map(name=>[name,hash(fs.readFileSync(path.join(root,name)))])),
    original_instruction_cases_added:0,scope:'Focused field-action asset/generic-gallery execution checks. Sheets preserve the original composite anchors and include all8 directions/all3 poses for unique normalLOD0/LOD2 and enlarged tables in renderword3 and mirrored8003. No browser engine, full-screen F3 equivalence, or sound-playback claim.'};
  fs.writeFileSync(path.join(directory,'asset-review-validation.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({passed:report.passed,rgba_crops_checked:cropChecks,exact_mirror_pairs_checked:mirrorChecks,gallery_selections:selections,sheets:Object.keys(sheets)},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
