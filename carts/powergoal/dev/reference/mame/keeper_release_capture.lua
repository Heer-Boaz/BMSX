-- Read-only capture of an original keeper throw/kick selected during attract.
local machine=manager.machine
assert(machine.system.name=='pwrgoal')
local cpu=assert(machine.devices[':maincpu'])
local space=assert(cpu.spaces.program)
local screen=assert(machine.screens[':screen'])
local directory=assert(os.getenv('PWRGOAL_KEEPER_CAPTURE_DIR'))
local kind=os.getenv('PWRGOAL_KEEPER_RELEASE_KIND') or 'any'
assert(kind=='any' or kind=='throw' or kind=='kick')
local limit=tonumber(os.getenv('PWRGOAL_KEEPER_CAPTURE_LIMIT') or '12000')
local window=tonumber(os.getenv('PWRGOAL_KEEPER_CAPTURE_WINDOW') or '130')
local tables={}
if kind~='kick' then
    for i=0,5 do tables[0x21b04+i*0x1c]='throw';tables[0x21bac+i*0x1c]='throw' end
end
if kind~='throw' then
    for i=0,5 do tables[0x21c54+i*0x30]='kick';tables[0x21d74+i*0x30]='kick' end
end
local function write(name,data)
    local path=directory..'/'..name
    local old=io.open(path,'rb');if old then old:close();error('Refusing overwrite: '..path) end
    local file=assert(io.open(path,'wb'));assert(file:write(data));assert(file:close())
end
local csv=assert(io.open(directory..'/keeper-state.csv','wb'))
csv:write('frame,actor,sequence,index,countdown,continuation,actor_x,actor_y,projected_x,projected_y,render_word,ball_x,ball_y,ball_height,owner,match_state\n')
local first,selected,selected_table,captures,last=nil,nil,nil,0,-1
local active=true
local function finish(reason,frame)
    if not active then return end;active=false;csv:close()
    write('complete.json',string.format('{"reason":"%s","frame":%d,"first_frame":%s,"actor":%s,"sequence":%s,"captures":%d,"mutations":"none"}\n',reason,frame,tostring(first or 'null'),tostring(selected or 'null'),tostring(selected_table or 'null'),captures))
end
local function capture(frame)
    local stem=string.format('frame-%06d',frame)
    for _,region in ipairs({{'workram',0x400000,0x20000},{'sprites',0x600000,0x10000},{'palette',0x440000,0x8000}}) do
        write(stem..'-'..region[1]..'.bin',space:read_range(region[2],region[2]+region[3]-1,8))
    end
    local err=screen:snapshot(directory..'/'..stem..'-screen.png');assert(not err,tostring(err))
    write(stem..'.json',string.format('{"frame":%d,"seconds":%.17g,"actor":%d,"phase":"completed_frame"}\n',frame,machine.time:as_double(),selected))
    captures=captures+1
end
_G.powergoal_keeper_release_notifiers={}
table.insert(_G.powergoal_keeper_release_notifiers,emu.add_machine_frame_notifier(function()
    if not active then return end
    local f=screen.frame_number;local frame=type(f)=='function' and screen:frame_number() or f
    if frame==last then return end;last=frame
    for _,actor in ipairs({0x412dc8,0x4138c8}) do
        local sequence=space:read_u32(actor+0xe6)&0xffffff
        csv:write(string.format('%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d\n',frame,actor,sequence,
            space:read_u16(actor+0x58),space:read_u16(actor+0x5a),space:read_u32(actor+0xde),
            space:read_u16(actor+6),space:read_u16(actor+8),space:read_u16(actor+0x4c),space:read_u16(actor+0x4e),space:read_u16(actor+0x20),
            space:read_u16(0x413b4e),space:read_u16(0x413b50),space:read_u16(0x413b52),space:read_u32(0x411b8a),space:read_u16(0x410090)))
        if not first and tables[sequence] then first=frame;selected=actor;selected_table=sequence end
    end
    if first then capture(frame) end
    if first and frame>=first+window then finish('release_window_complete',frame);machine:exit()
    elseif frame>=limit then finish('frame_limit',frame);machine:exit() end
end))
table.insert(_G.powergoal_keeper_release_notifiers,emu.add_machine_stop_notifier(function()finish('machine_stopped',last)end))
