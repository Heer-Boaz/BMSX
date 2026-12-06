-- Default World cabinet. Read what the P1 player sees and drive only
-- switches. No RAM/score writes. The optional box fixture is in the debugger.
local m=manager.machine
local sc=m.screens[':screen']
local ram=m.devices[':maincpu'].spaces.program
local ports=m.ioport.ports
local joy,buttons=ports[':IN.1'],ports[':IN.0']
local keys={joy:field(1),joy:field(2),joy:field(4),joy:field(8),buttons:field(1),
    buttons:field(2),ports[':EEPROMIN']:field(16),buttons:field(0x1000)}
local out=os.getenv('IC94_OUT')
local inputs=assert(io.open(out..'/edges.csv','w'));inputs:write('frame,switches\n')
local challenge=os.getenv('IC94_CHALLENGE')
local old=-1
local function word(addr) return (ram:read_u16(addr)~0x8000)-0x8000 end
local shots={[0xeb7]='foul',[0xec2]='official',[0xf35]='yellow',[0x106b]='free',
    [0x1ba1]='red',[0x1c52]='exit',[0x1048]='box-title'}
_G.discipline_frames=emu.add_machine_frame_notifier(function()
    local f=sc:frame_number()
    if f==1000 then m.debugger.visible_cpu=m.devices[':maincpu'];m.debugger.execution_state='stop' end
    local n=0
    if f>=1050 and f<1054 then n=64
    elseif (f>=1300 and f<1310) or (f>=1600 and f<1610) then n=128
    elseif (f>=1800 and f<1810) or (f>=2100 and f<2110) or (f>=2400 and f<2410) then n=16
    elseif f>=2820 then
        local a=ram:read_u32(0x410e90)
        if a>=0x40f568 and a<0x410068 then
            local x,y=word(a+8),word(a+10)
            local dist,dx,dy=0x7fffffff,0,0
            for b=0x410068,0x410968,256 do
                local ex,ey=word(b+8)-x,word(b+10)-y
                local d=ex*ex+ey*ey
                if ram:read_u16(b)~=0 and d<dist then dist,dx,dy=d,ex,ey end
            end
            if math.abs(dx)>40 and math.abs(dx)*2>=math.abs(dy) then n=dx<0 and 8 or 4 end
            if math.abs(dy)>40 and math.abs(dy)*2>=math.abs(dx) then n=n|(dy<0 and 2 or 1) end
            if ram:read_u32(0x411ab4)==a and ram:read_u16(0x410b68)&0x8000~=0 then n=f%64<28 and 8 or 24
            elseif challenge=='a' and dist<0x28000 and f%15<9 then n=n|16
            elseif challenge=='b' and dist<0x40000 and f%15<9 then n=n|32
            elseif dist<0x9000 and f%15<9 then n=32 end
        end
        local name=shots[ram:read_u16(0x408114)]
        if name then sc:snapshot(out..'/'..name..'.png') end
    end
    if old~=n then
        for i,k in ipairs(keys) do k:set_value((n>>(i-1))&1) end
        inputs:write(f,',',n,'\n');old=n
    end
    if f>=10300 then inputs:close();m:exit() end
end)
