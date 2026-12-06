-- Offline electrical measurement of the EN board's eight ES input ports.
-- NOT a song, played scene or sampled instrument. A single ROM word is
-- clocked into each bus; the original, firmware-programmed ES5510 runs.
local m=manager.machine
local f3=m.devices[':maincpu']
local cpu=m.devices[':taito_en:audiocpu']
local s=cpu.spaces.program
local ram=f3.spaces.program
local out=assert(io.open('pulses.csv','w'));out:write('port,time\n')
local region=m.memory.regions[':taito_en:ensoniq']
local value=os.getenv('IC94_POLARITY')=='negative' and 0x8100 or 0x7f00
local word=0 -- only the offline impulse device sees this synthetic sample
local h={}
h[1]=emu.add_machine_frame_notifier(function()
 local f=m.screens[':screen']:frame_number()
 if f==645 then
  region:write_u16(2*word,value)
  f3.state['SR'].value=0x2700;ram:write_u16(0x400000,0x60fe);f3.state['PC'].value=0x400000
  cpu.state['SR'].value=0x2700;s:write_u16(0x200,0x60fe);cpu.state['PC'].value=0x200
  for i=0,31 do s:write_u16(0x20001e,i);s:write_u16(0x200000,3) end
 end
 if f>=645 then ram:write_u32(0x4a0000,0) end
 if f>=685 and (f-685)%120==0 then
  local port=(f-685)//120
  if port==8 then out:close();m:exit();return end
  local phase=word<<9
  for v=0,11 do
   s:write_u16(0x20001e,32+v)
   for i=1,6 do s:write_u16(0x200000+2*i,0) end
   s:write_u16(0x20001e,v);s:write_u16(0x300000+2*v,0)
   s:write_u16(0x200002,1024)
   for _,off in ipairs({4,8,20}) do s:write_u32(0x200000+off,phase) end
   s:write_u16(0x20000c,0xfff0);s:write_u16(0x20000e,0xfff0)
   s:write_u16(0x200010,port%2==0 and 0xff00 or 0);s:write_u16(0x200012,port%2==1 and 0xff00 or 0)
   s:write_u16(0x200000,0xc04|(port//2)<<8)
  end
  out:write(port,',',('%.12f'):format(m.time:as_double()),'\n')
 end
end)
_G.impulse_test=h
