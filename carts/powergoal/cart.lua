module<entry>
local display<const> = require('cartlib/gx/display')
local gpu<const> = require('cartlib/gx/gpu')
local vram<const> = require('cartlib/gx/vram')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
local audio<const> = require('audio/match')
local ticks<const> = require('game/tick_clock')
local match<const> = require('game/match')
local pitch<const> = require('video/pitch')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local icu<const> = require('cartlib/input/icu')
local input_control<const>: *word = 0x08000064

display.reset_320x240()
local front, back, size<const> = vram.configure(2)
gpu.clear_color(front, size, 0xff102931)
gpu.clear_color(back, size, 0xff102931)
display.origin(front)
pitch.init()
input.add_player(1)
local actions<const> = {'up','down','left','right','a','b'}
audio.init()
powergoal = match.new()
pitch.present(powergoal,back)
display.origin(back)
front, back = back, front
local schedule<const> = ticks.new(apu.sample_sequence())
while true do
	vblank.wait()
	input.advance_frame()
	*input_control = icu.sample_next_vblank
	local keys = 0
	for i = 1, 6 do
		if input.is_action_pressed(1, clock.frame, actions[i]) then keys = keys | (1 << (i-1)) end
	end
	local redraw = false
	if powergoal.phase == 'full time' and input.is_action_just_pressed(1,clock.frame,'start') then
		powergoal = match.new()
		redraw = true
	end
	local now<const> = apu.sample_sequence()
	while now-schedule.deadline >= 0 do
		if powergoal.phase ~= 'full time' then
			local before<const> = powergoal.phase
			match.advance(powergoal,keys)
			audio.play(powergoal)
			redraw = redraw or before ~= 'goal' or powergoal.phase ~= before
		end
		ticks.next(schedule)
	end
	if redraw then
		pitch.present(powergoal,back)
		display.origin(back)
		front, back = back, front
	end
end
