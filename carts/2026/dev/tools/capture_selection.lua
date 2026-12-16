-- World 2.2O, paid pre-match selection. Only cabinet switches are written.
-- IC94_SELECT: solo, chosen, versus, versus-c, coop, early, late, right, timeout.
local m=manager.machine
local sc=m.screens[':screen']
local ram=m.devices[':maincpu'].spaces.program
local ports=m.ioport.ports
local route=assert(os.getenv('IC94_SELECT'))
local fields={coin1=ports[':EEPROMIN']:field(16),coin2=ports[':EEPROMIN']:field(32)}
for port=1,2 do
    local k=port==1 and 1 or 16
    for i,n in ipairs({'up','down','left','right'}) do fields[n..port]=ports[':IN.1']:field(k*2^(i-1)) end
    fields['start'..port]=ports[':IN.0']:field(port*4096)
    fields['confirm'..port]=ports[':IN.0']:field(route=='versus-c' and 4*k or k)
end
local changes={}
local function set(t,k,v)
    if not changes[t] then changes[t]={} end
    changes[t][k]=v
end
local function tap(t,k) set(t,k,1);set(t+4,k,0) end
local single=route=='solo' or route=='chosen' or route=='timeout'
tap(1050,'coin1')
if not single then tap(1110,'coin2') end
if route~='right' then tap(1300,'start1') end
if not single then tap(route=='early' and 1305 or route=='late' and 1510 or 1300,'start2') end
if route~='timeout' then
    if route=='late' then tap(1540,'right1');tap(1560,'right1') end
    if route=='coop' then tap(1540,'right2') end
    tap(1800,'confirm1');tap(1800,'confirm2')
    if route=='coop' then for i=0,4 do tap(2040+i*14,'left2') end end
    if route=='late' then tap(2040,'down1');tap(2060,'down1');tap(2080,'right1');tap(2100,'right1') end
    if single then tap(2100,'confirm1');tap(2400,'confirm1') else tap(2180,'confirm1');tap(2180,'confirm2') end
    if route=='chosen' then
        for i=0,4 do tap(2220+12*i,'right1') end
        tap(2300,'down1');tap(2315,'down1')
    end
end
local log=assert(io.open('fields.csv','w'))
log:write('frame,phase,timer,member1,cursor1,country1,member2,cursor2,country2,home,away,random\n')
_G.capture_selection=emu.add_machine_frame_notifier(function()
    local t=sc:frame_number()
    if changes[t] then for k,v in pairs(changes[t]) do fields[k]:set_value(v) end end
    if t<1250 then return end
    log:write(('%d,%d,%d'):format(t,ram:read_u8(0x411e0e),ram:read_u16(0x411de6)))
    for i=0,1 do
        local a=0x410e78+i*56
        log:write((',%d,%d,%d'):format(ram:read_u8(a+12),ram:read_u16(0x411d8e+i*16),ram:read_u8(a+20)))
    end
    log:write((',%d,%d,%04x\n'):format(ram:read_u8(0x410e6a),ram:read_u8(0x410e72),ram:read_u16(0x40e85c)))
    if t==1650 or t==2120 or t==2440 or t==3100 then sc:snapshot(t..'.png') end
    if t==3500 then log:close();m:exit() end
end)
