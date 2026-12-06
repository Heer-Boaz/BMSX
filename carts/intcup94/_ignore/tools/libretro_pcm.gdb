# A read-only probe on the public Libretro PCM callback in the debug-info WSL host.
# Write one stereo block at a time, before the SDL device queue can insert silence.
set pagination off
set confirm off
python
import os, gdb
sink = open(os.environ['IC94_PCM'], 'wb')
class StereoBatch(gdb.Breakpoint):
    def stop(self):
        frames = int(gdb.parse_and_eval('frames'))
        if frames:
            addr = int(gdb.parse_and_eval('data'))
            sink.write(gdb.selected_inferior().read_memory(addr, 4*frames))
        return False
StereoBatch('audio_output_sample_batch')
end
run
python sink.close()
