#include "gfx_pcrtc_pixel.h"
#include <iostream>
using namespace bmsx;
static u32 word(u32 a){u32 i=a>>1;return ((a&1?0xa5a5u:0x5a5au)^(i&0xffffu)^(i>>16))&0xffffu;}
int main(){GxGpuSoftwareState s(2u<<20);for(u32 i=0;i<s.vram.size();i++)s.vram[i]=word(i);unsigned count;std::cin>>count;
 for(unsigned n=0;n<count;n++){
  u32 tag,pm,bg,in1,in2,x1,y1,c1,x2,y2,c2,expected;
  std::cin>>std::hex>>tag>>pm>>bg>>in1>>in2>>x1>>y1>>c1>>x2>>y2>>c2>>expected;
  if(scanPixel(s,0xff21u,0,1,x1,y1,0,0)!=c1||scanPixel(s,0x42u,0,2,0,0,x2,y2)!=c2){std::cerr<<"source mismatch "<<std::dec<<n<<'\n';return 1;}
  if(scanPixel(s,pm,bg,in1|(in2<<1),x1,y1,x2,y2)!=expected){std::cerr<<"composite mismatch "<<std::dec<<n<<'\n';return 1;}
 }
 std::cout<<"PASS "<<std::dec<<count<<" joined scanout/compositor samples vs actual TS/C++ owners\n";
}
