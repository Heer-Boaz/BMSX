local m=manager.machine
local sc=m.screens[':screen']
local ram=m.devices[':maincpu'].spaces.program
local port=m.ioport.ports
local fields={coin=port[':EEPROMIN']:field(16),start=port[':IN.0']:field(0x1000),a=port[':IN.0']:field(1)}
local events={{1050,'coin',1},{1054,'coin',0},{1300,'start',1},{1310,'start',0},{1600,'start',1},{1610,'start',0},
 {1800,'a',1},{1810,'a',0},{2100,'a',1},{2110,'a',0},{2400,'a',1},{2410,'a',0}}
local e=1;local seen={};local off,ending,over=0,nil,nil
local skip=tonumber(os.getenv('IC94_SKIP'))
local out=os.getenv('IC94_CUP_OUT')
local report=assert(io.open(out..'/frames.csv','w'));report:write('frame,tick,round,home,away,scene\n')
local probe=os.getenv('IC94_FILM_READS') and dofile(os.getenv('IC94_FILM_READS'))
local function capture(f,round,label)
 assert(not sc:snapshot(out..'/'..label..'.png'))
 report:write(string.format('%d,%d,%d,%d,%d,%s\n',f,ram:read_u16(0x408114),round,
    ram:read_u8(0x410e6a),ram:read_u8(0x410e72),label))
end
_G.cup_capture=emu.add_machine_frame_notifier(function()
 local f=sc:frame_number()
 if f==1000 then m.debugger.visible_cpu=m.devices[':maincpu'];m.debugger.execution_state='stop' end
 if events[e] and f==events[e][1] then fields[events[e][2]]:set_value(events[e][3]);e=e+1 end
 if f<2600 then return end
 local round=ram:read_u16(0x40f55c);local timer=ram:read_u16(0x411f70)
 if round>0 and round<7 then
  if os.getenv('IC94_STOP')=='0' and round==1 and timer>0 and timer<=640 and (timer%32==0 or timer%32>=28) then
   capture(f,round,'wheel-'..timer)
  end
  if timer==640 and not seen[round] then seen[round]=true;capture(f,round,'ring'..round) end
  if os.getenv('IC94_STOP')=='1' and timer==642-3*round and not seen[round+10] then
   seen[round+10]=true;off=f+4;fields.a:set_value(1)
  end
 elseif round==7 then
  if ram:read_u16(0x4127ca)==15 and not seen.hero then seen.hero=f+60 end
  if f==seen.hero then capture(f,round,'champion') end
  local variant=ram:read_u16(0x412864)
  if not ending and variant>=1 and variant<=3 then ending=f end
  if ending then
   if probe then probe(out,f-ending,ram,sc) end
   if f-ending==340 then capture(f,round,'staff') end
   if f-ending==skip then off=f+3;fields.a:set_value(1) end
  end
 elseif ending and not over then
  over=f;if probe then probe(out,-1) end
 end
 if f==off then fields.a:set_value(0) end
 if over and f>=over+430 then capture(f,round,'after-cup');report:close();m:exit() end
end)
