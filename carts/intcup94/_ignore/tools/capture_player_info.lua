-- Observe the four FIX rows actually published by 2a148. The existing
-- cabinet input script runs independently. No CPU, palette or text writes.
local m=manager.machine
local ram=m.devices[':maincpu'].spaces.program
local screen=m.screens[':screen']
local out=os.getenv('IC94_OUT')
local events=assert(io.open(out..'/panels.csv','w'));events:write('frame,tick,change,panel\n')
local ends={0x61c532,0x61c436,0x61c332,0x61c230}
local lengths={10,13,9,8}
local first=os.getenv('IC94_INFO_FIRST')=='1'
local previous=false
local serial,at=0,-1
local milestone=os.getenv('IC94_MILESTONE')=='1'
local printed,first_print=0,0
_G.player_info_witness=emu.add_machine_frame_notifier(function()
    local f=screen:frame_number()
    if f<2800 then return end
    if milestone then
        local tick=ram:read_u16(0x408114)
        local text=ram:read_u16(0x4127ca)
        if text~=printed then printed=text;first_print=tick end
        if (text==0x13 or text==0x14) and tick==first_print+52 then
            screen:snapshot(out..'/milestone.png')
        end
    end
    local visible=ram:read_u16(0x61c330)==0x8253 and ram:read_u16(0x61c22e)==0x8246
    if previous~=visible then
        if visible then serial=serial+1 end
        events:write(f,',',ram:read_u16(0x408114),',',visible and 'show' or 'clear',',',serial,'\n');events:flush()
        previous=visible;at=f
    end
    if f==at+4 then
        local prefix=out..'/panel-'..serial..(visible and '-on' or '-off')
        local fix=assert(io.open(prefix..'.fix','wb'))
        for i,addr in ipairs(ends) do
            for col=1,lengths[i] do fix:write(string.pack('>I2',ram:read_u16(addr-2*col))) end
        end
        fix:close();screen:snapshot(prefix..'.png')
        if visible then
            local chr=assert(io.open(prefix..'.chr','wb'));chr:write(ram:read_range(0x61e000,0x61ffff,8));chr:close()
            local pal=assert(io.open(prefix..'.pal','wb'));pal:write(ram:read_range(0x440000,0x44007f,8));pal:close()
            if first then events:close();m:exit() end
        end
    end
end)
dofile(os.getenv('IC94_INPUT_SCRIPT'))
