module<entry>

-- A changing scanout and a continuous hardware voice exercise the transport.
-- The long retention test need not render or simulate a full game each tick.
local display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')

local pmode<const>: *word = 0x08010354
local background<const>: *word = 0x0801037c
local input_control<const>: *word = 0x08000064
local pad_buttons<const>: *word = 0x0800009c

apu.music(apu.sample_sequence() + 8, 10)
apu.delta(128, 0x8c000000)
apu.delta(129, 1)
apu.delta(132, 1)
apu.delta(134, 65536)
apu.delta(137, 0x400)
apu.delta(138, 0x40004000)
apu.delta(141, 0x8000)
apu.delta(144, 0x08000000)
apu.delta(147, 440)
apu.delta(0x8000, 16)

local function new_color_pattern()
	return { prefix = 0x40 }
end

local function complete_color_pattern(make)
	local pattern<const> = make()
	pattern.shift = 16
	pattern.input_mask = 0x7f
	pattern.tick_mask = 0xff
	return pattern
end

local colors<const> = complete_color_pattern(new_color_pattern)
local blue<const> = colors.prefix << colors.shift
local input_mask<const> = colors.input_mask
local tick_mask<const> = colors.tick_mask

display.reset_256x192()
*pmode = 0
-- Suspend with an implicit result placement still live in the guest frame.
local next_frame<const> = setmetatable({}, {
	__index = function(_, tick)
		vblank.wait()
		return tick
	end,
})
local frame = 0
while true do
	-- Advance an eight-bit palette LFSR. The result reaches scanout, and
	-- there is hot guest code even during a short seek from a cold snapshot.
	local shade = frame & tick_mask
	for _ = 1, 16 do
		if (shade & 1) ~= 0 then shade = (shade >> 1) ~ 0xb8
		else shade = shade >> 1 end
	end
	*background = blue | ((*pad_buttons & input_mask) << 8) | shade
	*input_control = 1
	frame = next_frame[frame + 1]
end
