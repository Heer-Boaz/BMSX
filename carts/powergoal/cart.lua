module<entry>
local display<const> = require('cartlib/gx/display')
local gpu<const> = require('cartlib/gx/gpu')
local vram<const> = require('cartlib/gx/vram')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local ticks<const> = require('game/tick_clock')
local reaction<const> = require('game/reaction')
local victim<const> = require('scenarios/victim')
local possession<const> = require('game/possession_action')
local held8<const> = require('scenarios/held8')
local sprites<const> = require('video/sprites')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local icu<const> = require('cartlib/input/icu')
local input_control<const>: *word = 0x08000064

display.reset_320x240()
local front, back, size<const> = vram.configure(2)
sprites.init()
input.add_player(1)
-- Isolated audition slots, not the original sound CPU's 32-voice allocator.
-- The two entry requests and later landing must be able to overlap.
local samples<const> = {
	[0x6d] = { source = apu.source(rom.audio('pg_landing')), slot = 0 },
	[0x7f] = { source = apu.source(rom.audio('pg_sfx7f')), slot = 0 },
	[0x89] = { source = apu.source(rom.audio('pg_sfx89')), slot = 1 },
	[0x74] = { source = apu.source(rom.audio('pg_sfx74')), slot = 2 },
}
gpu.clear_color(front, size, 0xff000000)
gpu.clear_color(back, size, 0xff000000)
display.origin(front)

-- Named original actor slots, not a match reset. At the final handoff:
-- Start = victim; Right + Start = captured human possession action.
local right_selected = false
while true do
	local advance, handoff
	if right_selected then
		powergoal = held8.new()
		powergoal.boundary = possession.select_action(powergoal.actor)
		advance, handoff = possession.advance, 0x14c10
	else
		powergoal = victim.new()
		advance, handoff = reaction.advance, 0x14ba8
	end
	local schedule<const> = ticks.new(apu.sample_sequence())
	repeat
		vblank.wait()
		input.advance_frame()
		*input_control = icu.sample_next_vblank
		local now<const> = apu.sample_sequence()
		while powergoal.boundary ~= handoff and now - schedule.deadline >= 0 do
			advance(powergoal)
			if powergoal.sound ~= 0 then
				local first<const> = samples[powergoal.sound]
				apu.play_plain(first.source, first.slot)
			end
			if powergoal.second_sound ~= 0 then
				local second<const> = samples[powergoal.second_sound]
				apu.play_plain(second.source, second.slot)
			end
			if powergoal.boundary ~= handoff then sprites.latch(powergoal) end
			ticks.next(schedule)
		end
		if sprites.present(back) then
			display.origin(back)
			front, back = back, front
		end
	until powergoal.boundary == handoff and input.is_action_just_pressed(1, clock.frame, 'start')
	right_selected = input.is_action_pressed(1, clock.frame, 'right')
end
