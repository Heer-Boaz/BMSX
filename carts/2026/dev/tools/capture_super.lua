-- Replay only physical switches. Reads of the field clock schedule
-- diagnostic images, never a choice of player, target, shot or button.
local m=manager.machine
local sc=m.screens[':screen']
local ram=m.devices[':maincpu'].spaces.program
local p=m.ioport.ports
local buttons,joy=p[':IN.0'],p[':IN.1']
local keys={joy:field(1),joy:field(2),joy:field(4),joy:field(8),buttons:field(1),buttons:field(2),
    buttons:field(4),p[':EEPROMIN']:field(16),buttons:field(0x1000)}
local out=os.getenv('IC94_OUT')
local inputs=assert(io.open(os.getenv('IC94_INPUT'),'r'))
inputs:read('*l')
local next_frame,separator,state=inputs:read('*n',1,'*n')
local variant=tonumber(os.getenv('IC94_VARIANT'))
local shots={[0xdc0]='special-menu',[0x13ba]='pass-receiver',[0x13ef]='super-shoot',[0x1457]='launch',[0x1489]='keeper'}
local comparisons={
    [0]={[0x1428]='caption',[0x1470]='powered-ball',[0x14ac]='impact',[0x1500]='landed'},
    [1]={[0x1440]='caption',[0x1484]='powered-ball',[0x14c0]='impact',[0x1518]='landed'},
    [2]={[0x1440]='caption',[0x1498]='powered-ball',[0x14c0]='impact',[0x14cc]='net',
        [0x14f4]='airborne',[0x1514]='second-bounce',[0x1524]='landed'}
}
for tick,name in pairs(comparisons[variant]) do shots[tick]=name end
_G.super_frames=emu.add_machine_frame_notifier(function()
    local f=sc:frame_number()
    if f==1000 then m.debugger.visible_cpu=m.devices[':maincpu'];m.debugger.execution_state='stop' end
    if next_frame==f then
        for i,k in ipairs(keys) do k:set_value((state>>(i-1))&1) end
        next_frame,separator,state=inputs:read('*n',1,'*n')
    end
    local shot=shots[ram:read_u16(0x408114)]
    if shot then sc:snapshot(out..'/'..shot..'.png') end
    if not next_frame then inputs:close();m:exit() end
end)
