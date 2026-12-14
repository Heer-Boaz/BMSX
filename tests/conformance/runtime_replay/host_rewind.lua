module<entry>

-- A changing scanout and a continuous hardware voice exercise the transport.
-- The long retention test need not render or simulate a full game each tick.
local display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence

local pmode<const>: *word = 0x08010354
local background<const>: *word = 0x0801037c
local input_control<const>: *word = 0x08000064
local pad_buttons<const>: *word = 0x0800009c

local music<const>: *apu_command_port = apu.music(*sample_sequence + 8, 10)
music->dest = 128
music->data = 0x8c000000
music->dest = 129
music->data = 1
music->dest = 132
music->data = 1
music->dest = 134
music->data = 65536
music->dest = 137
music->data = 0x400
music->dest = 138
music->data = 0x40004000
music->dest = 141
music->data = 0x8000
music->dest = 144
music->data = 0x08000000
music->dest = 147
music->data = 440
music->dest = 0x8000
music->data = 16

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
