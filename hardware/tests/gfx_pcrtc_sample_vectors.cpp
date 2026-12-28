#include "gfx_pcrtc_pixel.h"
#include <iostream>
using namespace bmsx;
static u32 word(u32 a){const u32 i=a>>1;return ((a&1?0xa5a5u:0x5a5au)^(i&0xffffu)^(i>>16))&0xffffu;}
int main(){GxGpuSoftwareState software(2u<<20),addressLow(2u<<20),addressHigh(2u<<20);
 for(u32 i=0;i<software.vram.size();i++){software.vram[i]=word(i);addressLow.vram[i]=i&0xffffu;addressHigh.vram[i]=i>>16;}
 unsigned count;std::cin>>count;for(unsigned n=0;n<count;n++){
 u32 circuit,x,y,expectA,expected;std::cin>>std::hex>>circuit>>x>>y>>expectA>>expected;
 const u32 pmode=circuit==0?0xff21u:0x42u;
 const u32 low=scanPixel(addressLow,pmode,0,1u<<circuit,x,y,x,y);
 const u32 high=scanPixel(addressHigh,pmode,0,1u<<circuit,x,y,x,y);
 const u32 a=gxGpuSoftwareRgb888WordToRgb555(low)|((low>>16)&0x8000u)|(gxGpuSoftwareRgb888WordToRgb555(high)<<16);
 if(a>>1!=expectA||scanPixel(software,pmode,0,1u<<circuit,x,y,x,y)!=expected){std::cerr<<"mismatch "<<std::dec<<n<<'\n';return 1;}
 }std::cout<<"PASS "<<std::dec<<count<<" PCRTC samples against actual TS/C++ scanout owners\n";}
