#include "gfx_pcrtc_pixel.h"
#include <iostream>
using namespace bmsx;
int main(){GxGpuSoftwareState image(4);unsigned count;std::cin>>count;for(unsigned n=0;n<count;n++){
 u32 pm,bg,c1,c2,in1,in2,expect;std::cin>>std::hex>>pm>>bg>>c1>>c2>>in1>>in2>>expect;
 image.vram[0]=gxGpuSoftwareRgb888WordToRgb555(c1)|((c1>>16)&0x8000u);
 image.vram[1]=gxGpuSoftwareRgb888WordToRgb555(c2)|((c2>>16)&0x8000u);
 const u32 actual=scanPixel(image,pm,bg,in1|(in2<<1),0,0,1,0);
 if(actual!=expect){std::cerr<<"case "<<std::dec<<n<<" got "<<std::hex<<actual<<" expected "<<expect<<'\n';return 1;}
 }std::cout<<"PASS "<<std::dec<<count<<" PCRTC composition pixels vs TS/C++ scanout owners\n";}
