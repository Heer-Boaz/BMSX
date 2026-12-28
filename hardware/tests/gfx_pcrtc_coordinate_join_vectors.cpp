#include "gfx_pcrtc_pixel.h"
#include <iostream>
using namespace bmsx;
static u32 word(u32 a){const u32 i=a>>1;return ((a&1u?0xa5a5u:0x5a5au)^(i&0xffffu)^(i>>16))&0xffffu;}
int main(){GxGpuSoftwareState software(2u<<20);for(u32 i=0;i<software.vram.size();i++)software.vram[i]=word(i);unsigned count;std::cin>>count;
 for(unsigned n=0;n<count;n++){
  u32 tag,pm,bg,sm1,sm2,field,running,ox,sy,f1,d1l,d1h,f2,d2l,d2h,expected_mask,ex1,ey1,ex2,ey2,expected;
  std::cin>>std::hex>>tag>>pm>>bg>>sm1>>sm2>>field>>running>>ox>>sy>>f1>>d1l>>d1h>>f2>>d2l>>d2h>>expected_mask>>ex1>>ey1>>ex2>>ey2>>expected;
  auto w=GX_GPU_PCRTC_RESET_CONFIG_WORDS;w[0]=pm;w[12]=sm1;w[14]=sm2;w[4]=d1l;w[5]=d1h;w[2]=f1;w[8]=d2l;w[9]=d2h;w[6]=f2;
  GxGpuPcrtcTiming timing;timing.update(w);if(timing.running!=static_cast<bool>(running))return 1;GxGpuPcrtcScanout scan;scan.setField(field);scan.update(w,timing);
  u32 mask=0,out[4]={};if(scan.outputActive){const u32 step=timing.signalStepX,crop=(scan.cropSignalX+step-1)/step;
   const i64 x=static_cast<i64>(ox)-crop,y=static_cast<i64>(sy)-scan.cropSignalY;
   for(u32 lane=0;lane<2;lane++){const auto &c=scan.circuits[lane];i64 row=y-c.fieldDisplayY;
    if(!c.enabled||x<c.displayX||x>=c.displayRight||row<0||row%scan.outputRowStep||row/scan.outputRowStep>=c.fieldDisplayLineCount)continue;
    const u32 k=x-c.displayX,first=c.sourcePhaseX/c.magnificationX,rem=c.sourcePhaseX%c.magnificationX;
    out[lane*2]=c.framebufferX+first+k*c.sourceAdvanceX+(rem+k*c.sourceRemainderStepX)/c.magnificationX;
    const u32 line=row/scan.outputRowStep,num=c.fieldSourceNumeratorY+line*c.fieldSourceNumeratorStepY;
    out[lane*2+1]=c.framebufferY+((num*c.fieldSourceDivisionMultiplierY)>>18)*c.fieldSourceStride+c.fieldSourcePhase;mask|=1u<<lane;
   }
  }
  if(mask!=expected_mask||((mask&1u)&&(out[0]!=ex1||out[1]!=ey1))||((mask&2u)&&(out[2]!=ex2||out[3]!=ey2))){std::cerr<<"coordinate mismatch "<<std::dec<<n<<'\n';return 1;}
  if(scanPixel(software,pm,bg,mask,out[0],out[1],out[2],out[3])!=expected){std::cerr<<"pixel mismatch "<<std::dec<<n<<'\n';return 1;}
 }
 std::cout<<"PASS "<<std::dec<<count<<" coordinate/fetch/composition samples vs actual TS/C++ scanout owners\n";
}
