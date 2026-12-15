-- Ordinary input only: enter a match, then observe an idle human team.
-- No RAM/register changes. The debugger captures an original announcement call.
local machine=manager.machine
local cpu=assert(machine.devices[':maincpu'])
local screen=assert(machine.screens[':screen'])
local space=assert(cpu.spaces.program)
local directory=assert(os.getenv('PWRGOAL_ANNOUNCEMENT_DIR'))
local controls={coin1={'EEPROMIN',0x10},start1={'IN.0',0x1000},button1={'IN.0',0x1}}
local fields={}
for name,c in pairs(controls) do fields[name]=assert(machine.ioport.ports[':'..c[1]]:field(c[2]));fields[name]:set_value(0) end
local events={{1050,'coin1',1},{1054,'coin1',0},{1300,'start1',1},{1310,'start1',0},{1600,'start1',1},{1610,'start1',0},{1800,'button1',1},{1810,'button1',0},{2100,'button1',1},{2110,'button1',0},{2400,'button1',1},{2410,'button1',0}}
local log=assert(io.open(directory..'/frame-state.csv','wb'))
log:write('frame,announcement,match,score0,score1\n')
local inputs=assert(io.open(directory..'/inputs.csv','wb'));inputs:write('frame,control,value\n')
local last=-1
_G.powergoal_announcement_probe={}
table.insert(_G.powergoal_announcement_probe,emu.add_machine_frame_notifier(function()
 local f=screen.frame_number;local frame=type(f)=='function' and screen:frame_number() or f
 if frame==last then return end;last=frame
 log:write(string.format('%d,%d,%d,%d,%d\n',frame,space:read_u16(0x410162),space:read_u16(0x410090),space:read_u16(0x4139ca),space:read_u16(0x413a4a)))
 for _,e in ipairs(events) do if e[1]==frame then fields[e[2]]:set_value(e[3]);inputs:write(string.format('%d,%s,%d\n',frame,e[2],e[3]));inputs:flush() end end
 if frame%600==0 then local p=assert(io.open(directory..'/frame-progress.json','wb'));p:write(string.format('{"screen_frame":%d}\n',frame));p:close() end
 if frame==1000 then machine.debugger.visible_cpu=cpu;machine.debugger.execution_state='stop' end
 if frame>=16000 then machine:exit() end
end))
table.insert(_G.powergoal_announcement_probe,emu.add_machine_stop_notifier(function()log:close();inputs:close() end))
