import { writeGenericCircuitRows } from 'bmsx-machine/render/backend/software/gx_gpu_scanout_specialized.generated';
import { GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA } from 'bmsx-machine/machine/devices/gx/gpu_pcrtc';
let seed=0x8a7b2913; function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;}
function hex(v:number){return (v>>>0).toString(16).padStart(8,'0');}
function word(a:number){const index=a>>>1; return (((a&1)?0xa5a5:0x5a5a)^(index&0xffff)^(index>>>16))&0xffff;}
// The image under test, plus two images that hold each word's own address, so
// that the scanout owner itself reports which word it reads.
const vram=new Uint16Array(1<<20),addressLow=new Uint16Array(1<<20),addressHigh=new Uint16Array(1<<20);
for(let i=0;i<vram.length;i++){vram[i]=word(i);addressLow[i]=i&0xffff;addressHigh[i]=i>>>16;}
const state={width:1},scanout={outputRowStep:1},target=new Uint32Array(1);
const c={framebufferX:0,framebufferY:0,displayX:0,displayRight:1,fieldDisplayY:0,fieldDisplayLineCount:1,
 sourcePhaseX:0,sourceDivisionMultiplierX:1<<18,magnificationX:1,sourceAdvanceX:1,sourceRemainderStepX:0,
 fieldSourceNumeratorY:0,fieldSourceDivisionMultiplierY:1<<18,fieldSourceStride:1,fieldSourcePhase:0,fieldSourceNumeratorStepY:1};
function sample(image:Uint16Array){
 target[0]=0xdeadbeef;
 writeGenericCircuitRows({vram:image,vramWordMask:0xfffff} as never,state as never,target,scanout as never,c as never,GX_GPU_PCRTC_SCANOUT_DRAW_RAW_RGBA);
 return target[0]!;
}
function stored(rgba:number){return ((rgba>>>3)&31)|(((rgba>>>11)&31)<<5)|(((rgba>>>19)&31)<<10)|((rgba>>>31)<<15);}
const count=4096;process.stdout.write(`${count}\n`);
for(let n=0;n<count;n++){
 const circuit=n&1;c.framebufferX=random();c.framebufferY=random();
 const a=stored(sample(addressLow))|(stored(sample(addressHigh))<<16);
 process.stdout.write(`${circuit} ${hex(c.framebufferX)} ${hex(c.framebufferY)} ${hex(a>>>1)} ${hex(sample(vram))}\n`);
}
