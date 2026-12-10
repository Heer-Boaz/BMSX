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

bss probe_tiles: u8[640]
local cells<const>: *u8 = probe_tiles
local wall = string.byte('#')
local seal = string.byte('$')
local rows = {}
local grid = {}
local paths = {}
local sink = 0
local keep = nil
local probe = { x = 0, y = 0 }

for y = 1, 20 do
	local glyphs = {}
	local codes = {}
	for x = 1, 32 do
		local code = 46
		if (x * 7 + y * 13) % 5 == 0 then code = 35 end
		if (x + y) % 37 == 0 then code = 36 end
		glyphs[x] = string.char(code)
		codes[x] = code
	end
	rows[y] = table.concat(glyphs)
	grid[y] = codes
end
for i = 1, 8 do
	paths[i] = 'state' .. string.char(96 + i) .. '.enter'
end

local function unit_arith()
	local acc = 0
	for i = 1, 400 do
		acc = (acc + i * 3) % 1021
	end
	sink = acc
end

local function unit_float()
	local acc = 0.5
	for i = 1, 400 do
		acc = (acc * 1.0001 + i / 7) - math.floor(acc)
	end
	sink = acc
end

local function unit_field_load()
	local o = probe
	local acc = 0
	for i = 1, 400 do
		acc = acc + o.x + o.y
	end
	sink = acc
end

local function unit_field_store()
	local o = probe
	for i = 1, 400 do
		o.x = i
		o.y = i
	end
end

local function unit_grid()
	for y = 1, 20 do
		local codes = grid[y]
		local start = (y - 1) * 32
		for x = 1, 32 do
			local tile = codes[x]
			if tile == seal then tile = wall end
			cells[start + x - 1] = tile
		end
	end
end

local function make_units()
	local out = 0
	local function nop2(a) return a end
	local function add3(a, b, c) return a + b + c end
	local actor = {}
	actor.__index = actor
	function actor:get() return self.x end
	local instance = setmetatable({ x = 1 }, actor)
	local function unit_call()
		local acc = 0
		for i = 1, 400 do
			acc = nop2(i)
		end
		out = acc
	end
	local function unit_call_args()
		local acc = 0
		for i = 1, 400 do
			acc = add3(acc, i, 1)
		end
		out = acc
	end
	local function unit_method()
		local o = instance
		local acc = 0
		for i = 1, 400 do
			acc = acc + o:get()
		end
		out = acc
	end
	local function zero() return 0 end
	local closures = { zero, zero, zero, zero, zero, zero, zero, zero }
	local function unit_closure()
		local acc = 0
		for i = 1, 100 do
			local f = function() return i + acc end
			closures[(i & 7) + 1] = f
			acc = closures[((i + 3) & 7) + 1]()
		end
		out = acc
	end
	local co_body = function()
		local n = 0
		while true do
			n = n + 1
			coroutine.yield(n)
		end
	end
	local co = coroutine.wrap(co_body)
	local function unit_coroutine()
		local acc = 0
		for i = 1, 100 do
			acc = acc + co()
		end
		out = acc
	end
	local function unit_pcall()
		local acc = 0
		for i = 1, 100 do
			local ok, value = pcall(nop2, i)
			acc = acc + value
		end
		out = acc
	end
	return unit_call, unit_call_args, unit_method, unit_closure, unit_coroutine, unit_pcall
end
local unit_call, unit_call_args, unit_method, unit_closure, unit_coroutine, unit_pcall = make_units()

local function unit_byte()
	for y = 1, 20 do
		local row = rows[y]
		local start = (y - 1) * 32
		for x = 1, 32 do
			local tile = string.byte(row, x)
			if tile == seal then tile = wall end
			cells[start + x - 1] = tile
		end
	end
end

local function unit_format()
	local n = 0
	for i = 1, 8 do
		n = n + #string.format('%s.%d', paths[i], i)
	end
	sink = n
end

local function unit_concat()
	local n = 0
	for i = 1, 32 do
		local s = paths[(i & 7) + 1] .. '.' .. tostring(i)
		n = n + #s
	end
	sink = n
end

local function unit_pairs()
	local n = 0
	for y = 1, 20 do
		for _, code in ipairs(grid[y]) do
			n = n + code
		end
	end
	for key, value in pairs(probe) do
		n = n + value
	end
	sink = n
end
-- enable

init()
*irq_mask_register = irq_vblank
run_phase('arith', unit_arith)
run_phase('float', unit_float)
run_phase('field_load', unit_field_load)
run_phase('field_store', unit_field_store)
run_phase('grid', unit_grid)
run_phase('call', unit_call)
run_phase('call_args', unit_call_args)
run_phase('method', unit_method)
run_phase('closure', unit_closure)
run_phase('coroutine', unit_coroutine)
run_phase('pcall', unit_pcall)
run_phase('byte', unit_byte)
run_phase('format', unit_format)
run_phase('concat', unit_concat)
run_phase('pairs', unit_pairs)
report()
