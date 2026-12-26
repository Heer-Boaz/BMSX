#include "render/backend/software/gx_gpu_scanout.cpp"
#include "render/backend/software/gx_gpu_state.h"
#include <iostream>
using namespace bmsx;
static u32 word(u32 a){const u32 i=a>>1;return ((a&1?0xa5a5u:0x5a5au)^(i&0xffffu)^(i>>16))&0xffffu;}
static u32 stored(u32 rgba){return ((rgba>>3)&31u)|(((rgba>>11)&31u)<<5)|(((rgba>>19)&31u)<<10)|((rgba>>31)<<15);}
int main(){GxGpuSoftwareState software(2u<<20,0),addressLow(2u<<20,0),addressHigh(2u<<20,0);
 for(u32 i=0;i<software.vram.size();i++){software.vram[i]=word(i);addressLow.vram[i]=i&0xffffu;addressHigh.vram[i]=i>>16;}
 unsigned count;std::cin>>count;for(unsigned n=0;n<count;n++){
 u32 circuit,x,y,expectA,expected;std::cin>>std::hex>>circuit>>x>>y>>expectA>>expected;
 const u32 a=stored(circuitPixel(addressLow,x,y))|(stored(circuitPixel(addressHigh,x,y))<<16);
 if(a>>1!=expectA||circuitPixel(software,x,y)!=expected){std::cerr<<"mismatch "<<std::dec<<n<<'\n';return 1;}
 }std::cout<<"PASS "<<std::dec<<count<<" PCRTC samples against actual TS/C++ scanout owners\n";}
