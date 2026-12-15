-- Cold World 2.2O cabinet. Run from an empty output directory (see twee-spelers.md).
local machine=manager.machine
local screen=machine.screens[':screen']
local ram=machine.devices[':maincpu'].spaces.program
local ports=machine.ioport.ports
local buttons,stick,coin=ports[':IN.0'],ports[':IN.1'],ports[':EEPROMIN']
local inputs={coin1=coin:field(16),coin2=coin:field(32),start1=buttons:field(0x1000),start2=buttons:field(0x2000),
    a1=buttons:field(1),a2=buttons:field(16),left2=stick:field(64),right2=stick:field(128)}
local route=assert(os.getenv('IC94_MULTI_ROUTE'))
local late=route=='join' or route=='joincoop'
local pk=route=='pk-draw' or route=='pk-right'
local extension=route=='paid2' or route=='paidboth' or pk
local log=assert(io.open('ports.csv','w'))
log:write('frame,goals0,team0,humans0,goals1,team1,humans1,minutes,seconds,dip,')
for p=1,2 do
    log:write(('state%d,member%d,captain%d,controlled%d'):format(p,p,p,p),p==1 and ',' or '\n')
end
local changes={}
local function set_at(f,key,value)
    if not changes[f] then changes[f]={} end
    changes[f][key]=value
end
local function pulse(f,key)
    set_at(f,key,1);set_at(f+5,key,0)
end
pulse(1050,'coin1');pulse(1110,'coin2')
for _,f in ipairs({1300,1600}) do
    if route~='twofirst' then pulse(f,'start1') end
    if not late then pulse(f,'start2') end
end
for f=1800,4100,107 do pulse(f,'a1');pulse(f,'a2') end
if late then pulse(3150,'start2') end
if route=='joincoop' then pulse(3250,'right2') end
if route=='same' then for f=2060,2190,13 do pulse(f,'left2') end end
if extension then
    pulse(3550,'coin1');pulse(3590,'coin2');pulse(3760,'start2')
    if route=='paidboth' or pk then pulse(3760,'start1') end
    if route=='pk-draw' then pulse(10780,'coin2');pulse(10830,'start2') end -- only 2P buys the post-PK continue
end
_G.capture_multiplayer=emu.add_machine_frame_notifier(function()
    local f=screen:frame_number()
    if pk and f==1000 then machine.debugger.execution_state='stop' end
    -- These are the only RAM writes, and only on time-up fixtures.
    if f==3450 and (extension or route=='draw') then
        ram:write_u16(0x410e68,0);ram:write_u16(0x410e70,extension and not pk and 1 or 0);ram:write_u16(0x411f06,0)
    end
    if changes[f] then for key,v in pairs(changes[f]) do inputs[key]:set_value(v) end end
    if route=='pk-right' and f>4200 and ram:read_u8(0x4128ca)~=0 then
        local taker=ram:read_u32(0x4128b6)==0x410eb0
        inputs.left2:set_value(taker and 1 or 0)
        inputs.a2:set_value(taker and ram:read_u8(0x4128cb)==0 and ram:read_u16(0x4128be)==0x6a and 1 or 0)
    end
    if f>=1000 and f%60==0 then
        log:write(f)
        for _,a in ipairs({0x410e68,0x410e70}) do
            log:write((',%d,%02x,%d'):format(ram:read_u16(a),ram:read_u8(a+2),ram:read_u8(a+3)))
        end
        log:write((',%d,%d,%04x'):format(ram:read_u8(0x411f06),ram:read_u8(0x411f07),ram:read_u16(0x4114a0)))
        for _,a in ipairs({0x410e78,0x410eb0}) do
            log:write((',%02x,%02x,%08x,%08x'):format(ram:read_u8(a+0x14),ram:read_u8(a+0xc),ram:read_u32(a+8),ram:read_u32(a+0x18)))
        end
        log:write('\n')
        if f==2880 or f>=3120 and f<=3480 or f==3960 then screen:snapshot(('%d.png'):format(f)) end
    end
    if route=='pk-right' then
        local age=ram:read_u16(0x408114)-0x1d14 -- this fixture's original qualifier
        if age>=95 and age<=100 or age>=109 and age<=113 or age==164 or age>=334 and age<=338 then screen:snapshot(('card-%d.png'):format(age)) end
    end
    if f==(pk and 17300 or 6000) then log:close();machine:exit() end
end)
