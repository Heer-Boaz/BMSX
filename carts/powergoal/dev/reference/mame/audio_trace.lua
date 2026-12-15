-- Observe Power Goal sound commands, ES5505 register writes and voice banks.
-- Does not replace or suppress any CPU write. Initial readback temporarily
-- selects each voice page and restores the original page before tracing.
local machine = manager.machine
assert(machine.system.name == "pwrgoal", "Audio evidence currently targets pwrgoal 2.5O")
local directory = assert(os.getenv("PWRGOAL_AUDIO_DIR"), "PWRGOAL_AUDIO_DIR is required")
local limit = tonumber(os.getenv("PWRGOAL_AUDIO_MAX_EVENTS") or "800000")
assert(limit and limit == math.floor(limit) and limit > 0 and limit <= 2000000)
local detail = os.getenv("PWRGOAL_AUDIO_DETAIL") or "source"
assert(detail == "source" or detail == "full", "Audio detail must be source or full")
local main = assert(machine.devices[":maincpu"])
local sound = assert(machine.devices[":taito_en:audiocpu"])
local mainspace = main.spaces["program"]
local soundspace = sound.spaces["program"]
local screen = machine.screens[":screen"]
local bankshare = assert(machine.memory.shares[":taito_en:otisbank"])
local function frame()
    local v = screen.frame_number
    return type(v) == "function" and screen:frame_number() or v
end
local function newfile(name)
    local path = directory .. "/" .. name
    local old = io.open(path, "rb")
    if old then old:close(); error("Refusing to overwrite " .. path) end
    return assert(io.open(path, "wb"))
end

local initial = newfile("initial-voices.csv")
initial:write("voice,control,frequency,start,end,accumulator,lvol,rvol,k1,k2,bank,active_last\n")
local page = soundspace:read_u16(0x20001e) & 0x7f
local shadow = {}
for voice = 0, 31 do
    soundspace:write_u16(0x20001e, voice)
    local function reg(index) return soundspace:read_u16(0x200000 + index * 2) end
    initial:write(string.format("%d,%04X,%04X,%08X,%08X,%08X,%04X,%04X,%04X,%04X,%04X,%d\n",
        voice, reg(0), reg(1), (reg(2) << 16) | reg(3), (reg(4) << 16) | reg(5),
        (reg(10) << 16) | reg(11), reg(8), reg(9), reg(7), reg(6),
        bankshare:read_u16(voice * 2), reg(13)))
end
soundspace:write_u16(0x20001e, page)
assert(initial:close())
local file = newfile("writes.csv")
file:write("event,kind,frame,seconds,pc,address,value,mask,page\n")
local context = newfile("start-context.csv")
context:write("event,frame,voice,reported_pc,a0,a1,a2,a3,a4,a5,a6,descriptor_address,voice_record_hex,descriptor_hex\n")
local count = 0
local observed = 0
local active = true
local keep = {}
_G.powergoal_audio_trace_handles = keep
local function finish(reason)
    if not active then return end
    active = false
    assert(file:close())
    assert(context:close())
    local ram = newfile("soundram-final.bin")
    assert(ram:write(soundspace:read_range(0, 0xffff, 8)))
    assert(ram:close())
    local meta = newfile("complete.json")
    meta:write(string.format('{"events":%d,"observed_writes":%d,"reason":"%s","frame":%d,"seconds":%.17g,"mame":"%s","clock_hz":15238090,"trace_taps_modify_guest_writes":false,"controlled_command_injection":%s,"native_main_sound_commands_suppressed":%s,"detail":"%s","filter":"ES page writes omitted with page saved in every event; identical non-CR/non-ACC register writes omitted; source mode additionally omits filter/volume registers and master volume"}\n',
        count, observed, reason, frame(), machine.time:as_double(), emu.app_version(),
        _G.powergoal_audio_injection_mode and "true" or "false",
        _G.powergoal_audio_block_native_commands and "true" or "false", detail))
    assert(meta:close())
    emu.print_info("Power Goal audio trace complete: " .. count .. " writes; " .. reason)
end
local function event(kind, cpu, address, value, mask)
    if not active then return end
    count = count + 1
    assert(file:write(string.format("%d,%s,%d,%.17g,%06X,%06X,%08X,%08X,%02X\n",
        count, kind, frame(), machine.time:as_double(), cpu.state["PC"].value,
        address, value & 0xffffffff, mask & 0xffffffff, page)))
    if count >= limit then finish("event limit reached") end
end
local function safe_bytes(address, size)
    address = address & 0xffffff
    if (address < 0x40000 and address + size <= 0x40000)
        or (address >= 0xff0000 and address + size <= 0x1000000)
        or (address >= 0xc00000 and address + size <= 0xc80000) then
        return soundspace:read_range(address, address + size - 1, 8)
    end
    return ""
end
local function hex_bytes(bytes)
    return (bytes:gsub(".", function(c) return string.format("%02X", string.byte(c)) end))
end
keep[#keep + 1] = soundspace:install_write_tap(0x200000, 0x20001f, "powergoal_es5505", function(offset, data, mask)
    observed = observed + 1
    if offset == 0x20001e then
        if (mask & 0x00ff) ~= 0 then page = data & 0x7f end
        return
    end
    local key = page * 16 + (offset - 0x200000) // 2
    local value = ((shadow[key] or 0) & (~mask & 0xffff)) | (data & mask)
    local unchanged = shadow[key] == value
    shadow[key] = value
    if detail == "source" and (offset == 0x20000c or offset == 0x20000e
        or offset == 0x200010 or offset == 0x200012) then return end
    -- Control can clear a hardware stop/IRQ bit, and accumulator writes can
    -- restart playback even when the CPU writes the same value again.
    if unchanged and offset ~= 0x200000 and offset ~= 0x200014 and offset ~= 0x200016 then return end
    if active and page < 0x40 and offset == 0x200000 and (mask & 3) == 3 and (data & 3) == 0 then
        local registers = {}
        for n = 0, 6 do registers[#registers + 1] = sound.state["A" .. n].value & 0xffffffff end
        local record = safe_bytes(registers[5], 0xb0)
        local descriptor = 0
        if #record >= 0x1a then descriptor = string.unpack(">I4", record, 0x17) end
        context:write(string.format("%d,%d,%d,%06X,%08X,%08X,%08X,%08X,%08X,%08X,%08X,%08X,%s,%s\n",
            count + 1, frame(), page & 31, sound.state["PC"].value,
            registers[1], registers[2], registers[3], registers[4], registers[5], registers[6], registers[7],
            descriptor, hex_bytes(record), hex_bytes(safe_bytes(descriptor, 0x80))))
    end
    event("es5505", sound, offset, data, mask)
end)
keep[#keep + 1] = soundspace:install_write_tap(0x300000, 0x30003f, "powergoal_voice_bank", function(offset, data, mask)
    observed = observed + 1
    event("bank", sound, offset, data, mask)
end)
keep[#keep + 1] = mainspace:install_write_tap(0xc00000, 0xc007ff, "powergoal_main_sound", function(offset, data, mask)
    observed = observed + 1
    if _G.powergoal_audio_block_native_commands and not _G.powergoal_audio_injecting
        and offset <= 0xc00480 then return end
    event("main_shared", main, offset, data, mask)
end)
keep[#keep + 1] = soundspace:install_write_tap(0x140000, 0x140fff, "powergoal_audio_shared", function(offset, data, mask)
    observed = observed + 1
    event("audio_shared", sound, offset, data, mask)
end)
keep[#keep + 1] = soundspace:install_write_tap(0x340000, 0x340003, "powergoal_master_volume", function(offset, data, mask)
    observed = observed + 1
    if detail == "full" then event("volume", sound, offset, data, mask) end
end)
keep[#keep + 1] = emu.add_machine_stop_notifier(function() finish("machine stopped") end)
keep[#keep + 1] = emu.add_machine_post_load_notifier(function() finish("state loaded") end)
keep[#keep + 1] = emu.add_machine_reset_notifier(function() finish("machine reset") end)
emu.print_info("Power Goal audio register trace ready")
