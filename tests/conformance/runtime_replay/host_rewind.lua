module<entry>

-- A changing scanout and a continuous hardware voice exercise the transport.
-- The long retention test need not render or simulate a full game each tick.
-- Bare metal: the BIOS and its generated modules only, no cart library.
local display_presets<const> = require('bmsx/gx_display_presets')
local gx_registers<const> = require('bmsx/gx_registers')

struct apu_command_port
	time: word
	dest: word
	data: word
end

local gp1<const>: *word = 0x08010240
local pmode<const>: *word = 0x08010354
local background<const>: *word = 0x0801037c
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008
local input_control<const>: *word = 0x08000064
local pad_buttons<const>: *word = 0x0800009c
local apu_port<const>: *word = 0x08000120
local sample_sequence<const>: *word = 0x08000200
local irq_vblank<const> = 0x0004

-- PAL timing and the 256x192 mode, as the display presets give them.
local dispfb1_low<const>: *word = 0x0801035c
local dispfb1_high<const>: *word = 0x08010360
local display1_low<const>: *word = 0x08010364
local display1_high<const>: *word = 0x08010368
local smode1_low<const>: *word = 0x080103ac
local smode1_high<const>: *word = 0x080103b0
local smode2_low<const>: *word = 0x080103b4
local smode2_high<const>: *word = 0x080103b8
local synch1_low<const>: *word = 0x080103bc
local synch1_high<const>: *word = 0x080103c0
local synch2_low<const>: *word = 0x080103c4
local synch2_high<const>: *word = 0x080103c8
local syncv_low<const>: *word = 0x080103cc
local syncv_high<const>: *word = 0x080103d0
*gp1 = gx_registers.gp1_reset_command
*gp1 = gx_registers.gp1_vram_y_address_extension_command
*gp1 = display_presets.mode_256x192_gp1_display_mode_command
*smode1_low = display_presets.pal_smode1_setup_low_word
*smode1_high = display_presets.pal_smode1_high_word
*synch1_low = display_presets.pal_synch1_low_word
*synch1_high = display_presets.pal_synch1_high_word
*synch2_low = display_presets.pal_synch2_low_word
*synch2_high = display_presets.pal_synch2_high_word
*syncv_high = display_presets.pal_syncv_high_word
*syncv_low = display_presets.mode_256x192_pcrtc_syncv_low_word
*smode2_low = display_presets.mode_256x192_pcrtc_smode2_low_word
*smode2_high = 0
*smode1_low = display_presets.pal_smode1_run_low_word
*gp1 = gx_registers.gp1_display_start_command
*dispfb1_low = display_presets.pcrtc_dispfb_gx16_1024_layout_word
*dispfb1_high = 0
*display1_low = display_presets.mode_256x192_pcrtc_display_low_word
*display1_high = display_presets.mode_256x192_pcrtc_display_high_word
*gp1 = display_presets.gp1_horizontal_display_range_command
*gp1 = display_presets.mode_256x192_gp1_vertical_range_command
*gp1 = gx_registers.gp1_display_enable_command

local vblanks = 0
function irq(flags)
	*irq_ack = flags
	vblanks = vblanks + 1
end
*irq_mask = irq_vblank

while (apu_port[6] >> 16) < 10 do end
local music<const>: *apu_command_port = 0x08000120
music->time = *sample_sequence + 8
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

*pmode = 0
-- Suspend with an implicit result placement still live in the guest frame.
local next_frame<const> = setmetatable({}, {
	__index = function(_, tick)
		local seen<const> = vblanks
		while vblanks == seen do
			await interrupt
		end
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
