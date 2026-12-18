-- Controlled coverage experiment: send each type-2 entry from the original
-- Power Goal sound table through the real dual-port command ring. The game
-- keeps running, so this is not an isolated sound-effect recording. All
-- injected packets and their originating ROM IDs are explicitly logged.
local root = assert(os.getenv("PWRGOAL_PROJECT_DIR"), "PWRGOAL_PROJECT_DIR is required")
_G.powergoal_audio_injection_mode = "original-type2-command-scan"
_G.powergoal_audio_block_native_commands = false
_G.powergoal_audio_injecting = false
dofile(root .. "/mame/audio_trace.lua")
local machine = manager.machine
local space = machine.devices[":maincpu"].spaces["program"]
local screen = machine.screens[":screen"]
local output = assert(os.getenv("PWRGOAL_AUDIO_DIR"))
local path = output .. "/injected-commands.csv"
local old = io.open(path, "rb")
if old then old:close(); error("Refusing to overwrite " .. path) end
local file = assert(io.open(path, "wb"))
file:write("index,frame,seconds,sound_id,record_address,packet_hex\n")
local commands = {}
local sequences = {}
local isolate = os.getenv("PWRGOAL_AUDIO_ISOLATE") == "1"
local maximum = space:read_u16(0xec25a)
assert(maximum == 208, "Unexpected Power Goal sound table")
for id = 0, maximum do
    local address = space:read_u32(0xebf16 + id * 4)
    if space:read_u8(address) == 2 then
        local b = {}
        for n = 1, 7 do b[n] = space:read_u8(address + n) end
        commands[#commands + 1] = {id = id, address = address, data = b}
    elseif space:read_u8(address) == 0 then
        sequences[space:read_u8(address + 1)] = true
    end
end
assert(#commands == 175, "Unexpected type-2 command count")
local index = 0
local prior = nil
local last_frame = -1
local start_frame = isolate and 1250 or 1100
local interval = 30
local function frame()
    local value = screen.frame_number
    return type(value) == "function" and screen:frame_number() or value
end
local function inject(id, address, packets, now)
    local producer = space:read_u16(0xc00480) // 2
    local consumer = space:read_u16(0xc00482) // 2
    local size = 0
    for _, packet in ipairs(packets) do size = size + #packet end
    assert(size < ((consumer - producer - 1) & 0x3ff), "Sound command ring is full")
    _G.powergoal_audio_injecting = true
    for _, packet in ipairs(packets) do
        local hex = {}
        for _, byte in ipairs(packet) do
            hex[#hex + 1] = string.format("%02X", byte)
            space:write_u8(0xc00000 + producer, byte)
            producer = (producer + 1) & 0x3ff
        end
        file:write(string.format("%d,%d,%.17g,%d,%06X,%s\n", index, now,
            machine.time:as_double(), id, address, table.concat(hex)))
    end
    space:write_u16(0xc00480, producer * 2)
    _G.powergoal_audio_injecting = false
end
local done = false
local function close()
    if done then return end
    done = true
    assert(file:close())
end
local handles = _G.powergoal_audio_trace_handles
handles[#handles + 1] = emu.add_machine_stop_notifier(close)
if isolate then
    handles[#handles + 1] = space:install_write_tap(0xc00000, 0xc00483, "powergoal_sound_command_isolation", function(offset, data, mask)
        if _G.powergoal_audio_block_native_commands and not _G.powergoal_audio_injecting then
            -- Preserve current shared RAM for native main-CPU writes; the
            -- sound CPU still consumes packets and updates its read pointer.
            return space:read_u32(offset)
        end
    end)
end
emu.register_frame_done(function()
    if done then return end
    local now = frame()
    if now == last_frame then return end
    last_frame = now
    if isolate and now == start_frame - 120 then
        _G.powergoal_audio_block_native_commands = true
        local packets = {}
        for sequence = 0, 127 do
            if sequences[sequence] then packets[#packets + 1] = {3, 0x82, sequence} end
        end
        packets[#packets + 1] = {3, 0x80, 1}
        packets[#packets + 1] = {3, 0x80, 2}
        packets[#packets + 1] = {3, 0x80, 3}
        inject(-3, 0, packets, now)
    elseif not isolate and now == start_frame - 1 then
        inject(-1, 0, {{3, 0x82, 0x10}}, now) -- Stop observed attract sequence 0x10.
    elseif now >= start_frame and (now - start_frame) % interval == 0 then
        index = index + 1
        if index <= #commands then
            local command = commands[index]
            local b = command.data
            local packets = {}
            if prior then packets[#packets + 1] = {5, 0x8f, prior[1], prior[3], prior[6]} end
            packets[#packets + 1] = {6, 0x8d, b[1], b[3], b[4], b[5]}
            packets[#packets + 1] = {6, 0x8e, b[1], b[3], b[6], b[2]}
            inject(command.id, command.address, packets, now)
            prior = b
        elseif index == #commands + 1 and prior then
            inject(-2, 0, {{5, 0x8f, prior[1], prior[3], prior[6]}}, now)
        elseif index == #commands + 5 then
            emu.print_info("Power Goal controlled audio scan completed: " .. #commands .. " commands")
            close()
            machine:exit()
        end
    end
end)
