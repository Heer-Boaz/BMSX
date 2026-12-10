module<entry>
-- Host-budget stress cart. Each phase runs one workload back to back for 24
-- frames, so every frame spends its whole cycle grant on it, then idles for 8
-- frames. The host's frame times give the cost of a saturated frame per
-- workload. Phase k occupies vblanks 8 + 32k .. 8 + 32k + 31.
local gx_display<const> = require('cartlib/gx/display')
gx_display.reset_320x240()
local irq_module<const> = require('cartlib/irq')
local irq_mask_register<const>: *word = 0x08000008
local irq_vblank<const> = 0x0004
local vblank_count = 0

local init<const> = function()
	irq_module.register(irq_vblank, function()
		vblank_count = vblank_count + 1
	end)
end

-- disable
local results = {}
local function wait_until(count)
	while vblank_count < count do
		halt_until_irq
	end
end
local function run_phase(name, unit)
	local slot = (vblank_count - 8 + 31) // 32
	if slot < 0 then slot = 0 end
	wait_until(8 + 32 * slot)
	local begin = vblank_count
	local finish = begin + 24
	local units = 0
	while vblank_count < finish do
		unit()
		units = units + 1
	end
	results[#results + 1] = { name = name, begin = begin, units = units }
end
local function report()
	for i = 1, #results do
		local result = results[i]
		print('hostbudget.phase', result.name, result.begin, result.units)
	end
	while true do
		halt_until_irq
	end
end

local sink = 0
local keep = nil
local live = {}
local live_count = 0
local seed = 12345

local function unit_build()
	local list = {}
	for i = 1, 64 do
		local o = {}
		o.kind = 'tile'
		o.x = i
		o.y = i
		o.state = 1
		o.room = 1
		o.hp = 3
		o.extra = false
		list[i] = o
	end
	keep = list
end

local function unit_ctor()
	local list = {}
	for i = 1, 64 do
		list[i] = { kind = 'tile', x = i, y = i, state = 1, room = 1, hp = 3, extra = false }
	end
	keep = list
end

local function unit_append()
	local list = {}
	for i = 1, 256 do
		list[#list + 1] = i
	end
	keep = list
end

local function unit_strings()
	local list = {}
	for i = 1, 32 do
		list[i] = 'room.' .. tostring(seed + i) .. '.wall'
	end
	seed = seed + 32
	keep = list
end

-- A large live set: the collector has this much to mark while garbage is made.
local function fill_live(target)
	while live_count < target do
		live_count = live_count + 1
		live[live_count] = { x = live_count, y = 0, link = false, name = 'o' }
	end
	for i = 1, live_count do
		live[i].link = live[(i * 7919) % live_count + 1]
	end
end

local function unit_scatter_read()
	local acc = 0
	local s = seed
	local n = live_count
	for i = 1, 256 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		local o = live[s % n + 1]
		acc = acc + o.x + o.link.x
	end
	seed = s
	sink = acc
end

local function unit_scatter_link()
	local s = seed
	local n = live_count
	for i = 1, 256 do
		s = (s * 1103515245 + 12345) & 0x7fffffff
		local o = live[s % n + 1]
		s = (s * 1103515245 + 12345) & 0x7fffffff
		o.link = live[s % n + 1]
	end
	seed = s
end
-- enable

init()
*irq_mask_register = irq_vblank
run_phase('build', unit_build)
run_phase('ctor', unit_ctor)
run_phase('append', unit_append)
run_phase('strings', unit_strings)
fill_live(16000)
run_phase('big_scatter_read', unit_scatter_read)
run_phase('big_scatter_link', unit_scatter_link)
run_phase('big_build', unit_build)
run_phase('big_ctor', unit_ctor)
run_phase('big_strings', unit_strings)
print('hostbudget.live', live_count)
report()
