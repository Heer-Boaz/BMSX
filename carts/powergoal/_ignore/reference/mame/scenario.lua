-- Deterministic input events and bounded frame observations for Power Goal.
-- Inputs are applied AFTER observing the named completed frame. They affect
-- subsequent emulation; the log records actual port/state bytes every frame.
local machine = manager.machine
assert(machine.system.name == "pwrgoal", "Scenario targets verified pwrgoal 2.5O")
local specification = assert(os.getenv("PWRGOAL_SCENARIO"), "PWRGOAL_SCENARIO is required")
local directory = assert(os.getenv("PWRGOAL_SCENARIO_DIR"), "PWRGOAL_SCENARIO_DIR is required")
local plan = assert(loadfile(specification))()
assert(type(plan) == "table" and plan.end_frame and plan.end_frame > 0)
local cpu = assert(machine.devices[":maincpu"])
local space = assert(cpu.spaces.program)
local screen = assert(machine.screens[":screen"])
local controls = {
    coin1={"EEPROMIN",0x10}, start1={"IN.0",0x1000},
    button1={"IN.0",0x1}, button2={"IN.0",0x2}, button3={"IN.0",0x4},
    up={"IN.1",0x1}, down={"IN.1",0x2}, left={"IN.1",0x4}, right={"IN.1",0x8}
}
local fields = {}
for name, control in pairs(controls) do
    local port = assert(machine.ioport.ports[":" .. control[1]], "Missing port " .. control[1])
    fields[name] = assert(port:field(control[2]), "Missing field " .. name)
    fields[name]:set_value(0)
end
local function quote(s)
    return '"' .. tostring(s):gsub('[%z\1-\31\\"]',function(c) return string.format("\\u%04x",c:byte()) end) .. '"'
end
local function json(v)
    if type(v)=="string" then return quote(v) end
    if type(v)=="number" then return string.format("%.17g",v) end
    if type(v)=="boolean" then return v and "true" or "false" end
    assert(type(v)=="table")
    local items={}
    if #v>0 then
        for _,value in ipairs(v) do items[#items+1]=json(value) end
        return "["..table.concat(items,",").."]"
    end
    local keys={}; for key in pairs(v) do keys[#keys+1]=key end; table.sort(keys)
    for _,key in ipairs(keys) do items[#items+1]=quote(key)..":"..json(v[key]) end
    return "{"..table.concat(items,",").."}"
end
-- Freeze the resolved data rather than only the source file that may dofile()
-- another plan. Explicit keys preserve arrays, empty tables and scalar types.
local function lua_literal(value,active_tables)
    local kind=type(value)
    if kind=="string" or kind=="number" or kind=="boolean" then
        return string.format("%q",value)
    end
    assert(kind=="table" and getmetatable(value)==nil,"Scenario must contain plain data tables")
    active_tables=active_tables or {}
    assert(not active_tables[value],"Scenario must not contain cyclic tables")
    active_tables[value]=true
    local items={}
    for key,item in pairs(value) do
        assert(type(key)=="string" or type(key)=="number","Unsupported scenario table key")
        items[#items+1]="["..lua_literal(key,active_tables).."]="..lua_literal(item,active_tables)
    end
    table.sort(items)
    active_tables[value]=nil
    return "{"..table.concat(items,",").."}"
end
local function write(name,data)
    local path=directory.."/"..name
    local old=io.open(path,"rb"); if old then old:close();error("Refusing overwrite: "..path) end
    local f=assert(io.open(path,"wb"));assert(f:write(data));assert(f:close())
end
local events={}
for _,event in ipairs(plan.events or {}) do
    assert(event.frame==math.floor(event.frame) and event.frame>=0 and event.frame<=plan.end_frame)
    assert(fields[event.control],"Unknown control "..event.control)
    assert(event.value==0 or event.value==1)
    events[event.frame]=events[event.frame] or {}; table.insert(events[event.frame],event)
end
local wanted={};for _,frame in ipairs(plan.capture_frames or {}) do wanted[frame]=true end
for _,range in ipairs(plan.capture_ranges or {}) do
    assert(range.first>=1 and range.last<=plan.end_frame and range.step>=1)
    for frame=range.first,range.last,range.step do wanted[frame]=true end
end
local eventlog=assert(io.open(directory.."/events.jsonl","wb"))
local samples=assert(io.open(directory.."/frame-state.csv","wb"))
samples:write("frame,pc,p1_prev,p1_current,p1_pressed,p1_released,record_413b4e,record_413b50,record_413b52\n")
write("scenario.json",json({name=plan.name or "unnamed",plan=plan,mame=emu.app_version(),
    phase="Observe completed frame, then apply inputs for subsequent emulation",
    control_map=controls,source=specification}).."\n")
write("scenario-resolved.lua","-- Frozen resolved scenario; no source-file dependencies.\nreturn "..lua_literal(plan).."\n")
local function apply(frame)
    for _,event in ipairs(events[frame] or {}) do
        fields[event.control]:set_value(event.value)
        eventlog:write(json({frame=frame,control=event.control,value=event.value,phase="after_completed_frame"}).."\n")
        eventlog:flush()
    end
end
local captures=0
local function capture(frame)
    local stem=string.format("frame-%06d",frame)
    for _,region in ipairs({{"workram",0x400000,0x20000},{"sprites",0x600000,0x10000},{"palette",0x440000,0x8000}}) do
        write(stem.."-"..region[1]..".bin",space:read_range(region[2],region[2]+region[3]-1,8))
    end
    local err=screen:snapshot(directory.."/"..stem.."-screen.png");assert(not err,tostring(err))
    write(stem..".json",json({frame=frame,seconds=machine.time:as_double(),pc=cpu.state.PC.value,
        a2=cpu.state.A2.value,a5=cpu.state.A5.value,phase="completed_frame_before_input_change"}).."\n")
    captures=captures+1
end
local active=true
local function finish(reason,frame)
    if not active then return end;active=false
    for _,field in pairs(fields) do field:clear_value() end
    samples:close();eventlog:close()
    write("complete.json",json({reason=reason,frame=frame,captures=captures}).."\n")
end
local last=-1
_G.powergoal_scenario_notifiers={}
table.insert(_G.powergoal_scenario_notifiers,emu.add_machine_frame_notifier(function()
    if not active then return end
    local f=screen.frame_number; local frame=type(f)=="function" and screen:frame_number() or f
    if frame==last then return end
    if last==-1 and frame>0 and events[0] then
        finish("missed_frame_zero",frame);machine:exit();return
    end
    if frame<last then finish("unexpected_frame_rewind",frame);machine:exit();return end
    last=frame
    samples:write(string.format("%d,%06x,%02x,%02x,%02x,%02x,%d,%d,%d\n",frame,cpu.state.PC.value,
        space:read_u8(0x413c48),space:read_u8(0x413c49),space:read_u8(0x413c4a),space:read_u8(0x413c4b),
        space:read_u16(0x413b4e),space:read_u16(0x413b50),space:read_u16(0x413b52)))
    if wanted[frame] then capture(frame) end
    apply(frame)
    if plan.save_frame==frame then machine:save(directory.."/checkpoint.sta") end
    if frame>=plan.end_frame then finish("scenario_complete",frame);machine:exit() end
end))
table.insert(_G.powergoal_scenario_notifiers,emu.add_machine_stop_notifier(function()finish("machine_stopped",last)end))
emu.print_info("Power Goal input scenario ready: "..(plan.name or "unnamed"))
