module<entry>
local display<const> = require('cartlib/gx/display')
local gpu<const> = require('cartlib/gx/gpu')
local vram<const> = require('cartlib/gx/vram')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local ticks<const> = require('game/tick_clock')
local reaction<const> = require('game/reaction')
local scenario<const> = require('scenarios/victim')
local sprites<const> = require('video/sprites')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local icu<const> = require('cartlib/input/icu')
local input_control<const>: *word = 0x08000064

display.reset_320x240()
local front, back, size<const> = vram.configure(2)
sprites.init()
input.add_player(1)
local samples<const> = { [0x6d] = apu.source(rom.audio('pg_landing')) }
gpu.clear_color(front, size, 0xff000000)
gpu.clear_color(back, size, 0xff000000)
display.origin(front)

-- This is an executable actor slot, not a match reset. Hold the last drawn
-- interval at the still-external 14ba8. 'start' re-enters the measured seed.
powergoal = scenario.new()
local schedule = ticks.new(apu.sample_sequence())
while true do
	vblank.wait()
	input.advance_frame()
	*input_control = icu.sample_next_vblank
	local now<const> = apu.sample_sequence()
	if powergoal.boundary == 0x14ba8 and input.is_action_just_pressed(1, clock.frame, 'start') then
		powergoal = scenario.new()
		schedule = ticks.new(now)
	end
	while powergoal.boundary ~= 0x14ba8 and now - schedule.deadline >= 0 do
		reaction.advance(powergoal)
		if powergoal.sound ~= 0 then apu.play_plain(samples[powergoal.sound], 0) end
		if powergoal.boundary ~= 0x14ba8 then sprites.latch(powergoal) end
		ticks.next(schedule)
	end
	if sprites.present(back) then
		display.origin(back)
		front, back = back, front
	end
end
