# Read-only x86-64 System V probe on the actual APU MMIO write thunks.
# No core struct offsets, guest writes, debugger game state or generated score.
set pagination off
set confirm off
set breakpoint pending on
python
import os, gdb
sink=open(os.environ['IC94_BUS'],'w')
sink.write('output_frames,cmd,source,frames,slot,gain,start,channels\n')
pcm=open(os.environ['IC94_PCM'],'wb') if 'IC94_PCM' in os.environ else None
out=0
latch=[0]*21
class Callback(gdb.Breakpoint):
    def stop(self):
        global out
        frames=int(gdb.parse_and_eval('frames'))
        if pcm and frames:
            pcm.write(gdb.selected_inferior().read_memory(int(gdb.parse_and_eval('data')),4*frames))
        out+=frames
        return False
class Parameter(gdb.Breakpoint):
    def stop(self):
        r=(int(gdb.parse_and_eval('$esi'))-0x08000120)//4
        latch[r]=int(gdb.parse_and_eval('$edx')) & 0xffffffff
        return False
class Command(gdb.Breakpoint):
    def stop(self):
        cmd=int(gdb.parse_and_eval('$edx'))
        sink.write('%d,%d,%d,%d,%d,%d,%d,%d\n'%(out,cmd,latch[0],latch[5],latch[10],latch[12],latch[13],latch[3]))
        latch[:]=[0]*21
        return False
taps=(Callback('audio_output_sample_batch'),Parameter('bmsx::ApuCommandLatch::parameterWriteThunk'),
      Command('bmsx::ApuCommandIngress::onCommandWriteThunk'))
if 'IC94_PCM_START_CAPTURE' in os.environ:
    for tap in taps:tap.enabled=False
    class Begin(gdb.Breakpoint):
        def stop(self):
            if gdb.parse_and_eval('filename').string()==os.environ['IC94_PCM_START_CAPTURE']:
                for tap in taps:tap.enabled=True
                self.enabled=False
            return False
    Begin('screenshot_save_png')
end
run
python
sink.close()
if pcm:pcm.close()
end
