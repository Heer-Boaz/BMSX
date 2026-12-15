-- Power Goal pilot: bounded, read-only end-of-frame RAM capture.
-- Run with MAME's -autoboot_script option; see ../docs/runtime.md.
-- This script uses documented MAME 0.289 Lua APIs.
-- Environment variables are configuration, not a format/version contract.

local function integer_option(name, default, minimum, maximum)
    local raw = os.getenv(name)
    local value = default
    if raw then value = tonumber(raw) end
    assert(value and value == math.floor(value) and value >= minimum and value <= maximum,
        name .. " must be an integer from " .. minimum .. " through " .. maximum)
    return value
end

local directory = os.getenv("PWRGOAL_CAPTURE_DIR") or "captures/run-001"
-- MAME interprets relative snapshot paths under its snapshot directory. Make
-- the capture directory absolute so PNGs sit beside their RAM and JSON files.
if directory:sub(1, 1) ~= "/" and not directory:match("^%a:[/\\]") then
    directory = require("lfs").currentdir() .. "/" .. directory
end
assert(not directory:find("%%"), "Capture directory must not contain percent conversion specifiers")
local mode = os.getenv("PWRGOAL_CAPTURE_MODE") or "scheduled"
local first_frame = integer_option("PWRGOAL_CAPTURE_START", 300, 1, 10000000)
local interval = integer_option("PWRGOAL_CAPTURE_INTERVAL", 30, 1, 10000000)
local maximum = integer_option("PWRGOAL_CAPTURE_COUNT", 8, 1, 120)
assert(mode == "scheduled" or mode == "manual", "PWRGOAL_CAPTURE_MODE must be scheduled or manual")
assert(type(emu.add_machine_frame_notifier) == "function",
    "This script requires MAME's documented add_machine_frame_notifier Lua API")
assert(not _G.powergoal_capture_session, "Capture script is already loaded in this session")

local machine = manager.machine
local game = machine.system.name
assert(game == "pwrgoal" or game == "hthero95" or game == "hthero95u" or game == "hthero95a",
    "This capture map is only for Power Goal / Hat Trick Hero '95")
local cpu = assert(machine.devices[":maincpu"], "maincpu device is missing")
local space = assert(cpu.spaces["program"], "maincpu program space is missing")
local screen = assert(machine.screens[":screen"], "screen device is missing")
local function screen_frame_number()
    local value = screen.frame_number
    -- MAME 0.276 exposes a method; current documentation describes a property.
    return type(value) == "function" and screen:frame_number() or value
end

-- Ranges from mamedev/mame, taito_f3_state::f3_map.
-- The Work RAM mirror at 0x420000 is deliberately not duplicated.
-- Write-only video control registers and I/O are not read by this script.
local regions = {
    {name = "workram",    base = 0x400000, size = 0x20000},
    {name = "palette",    base = 0x440000, size = 0x08000},
    {name = "sprites",    base = 0x600000, size = 0x10000},
    {name = "playfields", base = 0x610000, size = 0x0c000},
    {name = "text",       base = 0x61c000, size = 0x02000},
    {name = "characters", base = 0x61e000, size = 0x02000},
    {name = "lines",      base = 0x620000, size = 0x10000},
    {name = "pivot",      base = 0x630000, size = 0x10000},
}

local function quoted(value)
    return '"' .. tostring(value):gsub('[%z\1-\31\\"]', function(c)
        return string.format("\\u%04x", string.byte(c))
    end) .. '"'
end

local function json(value)
    local kind = type(value)
    if kind == "string" then return quoted(value) end
    if kind == "boolean" then return value and "true" or "false" end
    if kind == "number" then
        assert(value == value and value ~= math.huge and value ~= -math.huge)
        return string.format("%.17g", value)
    end
    assert(kind == "table", "Unsupported JSON value: " .. kind)
    local parts = {}
    if #value > 0 then
        for _, item in ipairs(value) do parts[#parts + 1] = json(item) end
        return "[" .. table.concat(parts, ",") .. "]"
    end
    local keys = {}
    for key in pairs(value) do keys[#keys + 1] = key end
    table.sort(keys)
    for _, key in ipairs(keys) do parts[#parts + 1] = quoted(key) .. ":" .. json(value[key]) end
    return "{" .. table.concat(parts, ",") .. "}"
end

local function write_new(name, bytes)
    local path = directory .. "/" .. name
    local existing = io.open(path, "rb")
    if existing then
        existing:close()
        error("Refusing to overwrite " .. path .. "; choose a fresh capture directory")
    end
    local file, err = io.open(path, "wb")
    assert(file, "Cannot write " .. path .. "; create the output directory first: " .. tostring(err))
    local ok, why = file:write(bytes)
    if not ok then file:close(); error("Write failed: " .. tostring(why)) end
    assert(file:close(), "Close failed for " .. path)
end

local function write_json(name, data)
    write_new(name, json(data) .. "\n")
end

local count = 0
local relative_frame = 0
local pending = false
local active = true
local last_screen_frame = screen_frame_number()
local subscriptions = {}

local function stop(reason)
    if not active then return end
    active = false
    write_json("complete.json", {reason = reason, captures = count, relative_frame = relative_frame})
    emu.print_info("Power Goal capture stopped: " .. reason .. " (" .. count .. " captures)")
end

local function registers()
    local result = {}
    for _, name in ipairs({"PC", "SR", "SP", "VBR", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7",
                           "A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7"}) do
        local state = cpu.state[name]
        if state then result[name] = string.format("0x%08X", state.value & 0xffffffff) end
    end
    return result
end

local function capture(screen_frame)
    local stem = string.format("capture-%03d-frame-%09d", count + 1, screen_frame)
    local files = {}
    for _, region in ipairs(regions) do
        -- width 8 preserves CPU-address byte order irrespective of host endianness.
        local bytes = space:read_range(region.base, region.base + region.size - 1, 8)
        assert(#bytes == region.size, "Wrong dump length for " .. region.name)
        local name = stem .. "-" .. region.name .. ".bin"
        write_new(name, bytes)
        files[#files + 1] = {
            name = region.name, file = name, address = string.format("0x%06X", region.base),
            size = region.size, byte_order = "CPU address order (big endian for multibyte values)"
        }
    end
    local snapshot = stem .. "-screen.png"
    local existing = io.open(directory .. "/" .. snapshot, "rb")
    if existing then existing:close(); error("Refusing to overwrite " .. snapshot) end
    local snapshot_error = screen:snapshot(directory .. "/" .. snapshot)
    assert(not snapshot_error, "Screen snapshot failed: " .. tostring(snapshot_error))
    write_json(stem .. ".json", {
        game = game, screen_frame = screen_frame, relative_frame = relative_frame,
        emulated_seconds = machine.time:as_double(), registers = registers(), regions = files,
        phase = "machine frame-complete callback", capture_index = count + 1, screenshot = snapshot
    })
    count = count + 1
    emu.print_info("Power Goal captured " .. stem)
    if count >= maximum then stop("capture limit reached") end
end

write_json("session.json", {
    game = game, mode = mode, first_relative_frame = first_frame, interval = interval,
    maximum_captures = maximum, initial_screen_frame = last_screen_frame,
    mame_build = emu.app_version(),
    input_recording = os.getenv("PWRGOAL_INPUT_RECORDING") or "not supplied",
    note = "RAM observations, not a MAME save state or a proof of deterministic replay",
    regions = regions
})

-- Keep notifier subscriptions alive. The console entry point queues a capture
-- for the next frame boundary; it never pauses or mutates emulated memory.
_G.powergoal_capture_session = {subscriptions = subscriptions}
_G.powergoal_capture_now = function()
    assert(active, "Capture has stopped; restart with a fresh output directory")
    pending = true
end

subscriptions[#subscriptions + 1] = emu.add_machine_frame_notifier(function()
    if not active then return end
    local frame = screen_frame_number()
    if frame == last_screen_frame then return end
    if frame < last_screen_frame then stop("screen frame moved backwards"); return end
    last_screen_frame = frame
    relative_frame = relative_frame + 1
    local due = mode == "scheduled" and relative_frame >= first_frame
        and ((relative_frame - first_frame) % interval == 0)
    if pending or due then
        pending = false
        local ok, err = pcall(capture, frame)
        if not ok then
            active = false
            emu.print_error("Power Goal capture failed: " .. tostring(err)
                .. ". Partial files may remain; only captures with a JSON sidecar are complete.")
        end
    end
end)
subscriptions[#subscriptions + 1] = emu.add_machine_reset_notifier(function() stop("machine reset") end)
subscriptions[#subscriptions + 1] = emu.add_machine_post_load_notifier(function() stop("save state loaded") end)
subscriptions[#subscriptions + 1] = emu.add_machine_stop_notifier(function() stop("machine stopped") end)
emu.print_info("Power Goal bounded capture ready: " .. mode .. " -> " .. directory)
