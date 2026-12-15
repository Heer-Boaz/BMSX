-- Stop at a selected emulated frame so an accompanying -debugscript can
-- collect a bounded instruction trace. See captures/gameplay-trace-001/probe.debug.
local machine = manager.machine
local debugger = assert(machine.debugger, "Start MAME with -debug and an active debugger")
local cpu = assert(machine.devices[":maincpu"])
local screen = assert(machine.screens[":screen"])
local wanted = tonumber(os.getenv("PWRGOAL_TRACE_FRAME") or "1560")
local directory = assert(os.getenv("PWRGOAL_TRACE_DIR"), "PWRGOAL_TRACE_DIR is required")
assert(wanted and wanted == math.floor(wanted) and wanted > 0)
assert(machine.system.name == "pwrgoal", "This trace scenario targets pwrgoal")
local done = false
_G.powergoal_trace_subscription = emu.add_machine_frame_notifier(function()
    local value = screen.frame_number
    local frame = type(value) == "function" and screen:frame_number() or value
    if done or frame < wanted then return end
    done = true
    local path = directory .. "/trigger.json"
    local old = io.open(path, "rb")
    if old then old:close(); error("Refusing to overwrite " .. path) end
    local file = assert(io.open(path, "wb"))
    file:write(string.format(
        '{"screen_frame":%d,"emulated_seconds":%.17g,"observed_pc":"0x%06X","observed_a5":"0x%08X","meaning":"frame callback requested debugger stop; trace starts when debugger next stops"}\n',
        frame, machine.time:as_double(), cpu.state["PC"].value, cpu.state["A5"].value))
    assert(file:close())
    debugger.visible_cpu = cpu
    debugger.execution_state = "stop"
end)
