module<entry>
local match_phase<const> = require('rules/match_phase')
local display<const> = require('cartlib/gx/display')
local gpu<const> = require('cartlib/gx/gpu')
local vram<const> = require('cartlib/gx/vram')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local ticks<const> = require('game/tick_clock')
local cabinet<const> = require('game/cabinet')
local pitch<const> = require('video/pitch')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local icu<const> = require('cartlib/input/icu')
local input_control<const>: *word = 0x08000064

display.reset_320x240()
local front,back,size<const> = vram.configure(2)
gpu.clear_color(front,size,0xff000000);gpu.clear_color(back,size,0xff000000)
display.origin(front)
pitch.init()
-- Port numbers distinguish gamepads; the keyboard has one shared bitmap.
-- Cabinet action names deliberately do not inherit overlapping default keys.
local actions<const> = {'move_up','move_down','move_left','move_right','shoot','pass','coin','join'}
local pads<const> = {move_up={'up'},move_down={'down'},move_left={'left'},move_right={'right'},shoot={'a'},pass={'b'},coin={'rb'},join={'start'}}
input.add_player(1)
input.push_context(1,'cabinet',{move_up={'ArrowUp'},move_down={'ArrowDown'},move_left={'ArrowLeft'},move_right={'ArrowRight'},
	shoot={'KeyX'},pass={'KeyC'},coin={'Digit5'},join={'Digit1'}},pads)
input.add_player(2)
input.push_context(2,'cabinet',{move_up={'KeyW'},move_down={'KeyS'},move_left={'KeyA'},move_right={'KeyD'},
	shoot={'KeyF'},pass={'KeyG'},coin={'Digit6'},join={'Digit2'}},pads)
live_game=cabinet.enter(0,0,0,0)
pitch.present(live_game,back);display.origin(back);front,back=back,front
-- Establish the input / arcade-clock phase at a display edge, not at
-- whichever sample happens to finish uploading the initial scene.
vblank.wait()
local schedule<const> = ticks.new(apu.sample_sequence())
while true do
	vblank.wait()
	input.advance_frame()
	*input_control=icu.sample_next_vblank
	local keys=0
	for port=1,2 do
		for i=1,8 do
			if input.is_action_pressed(port,clock.frame,actions[i]) then keys=keys|(1<<((port-1)*8+i-1)) end
		end
	end
	local redraw=false
	local now<const> = apu.sample_sequence()
	if live_game.phase>=match_phase.field_entry then stands.update(now) end
	while now-schedule.deadline>=0 do
		local changed<const>,next_match<const> = cabinet.advance(live_game,keys)
		if next_match then live_game=next_match end
		if changed then redraw=true end
		ticks.next(schedule)
	end
	local audio_now<const> = apu.sample_sequence()
	music.band.update(audio_now)
	if live_game.phase==match_phase.goal_celebration then music.announcer.update(audio_now) end
	if redraw then pitch.present(live_game,back);display.origin(back);front,back=back,front end
end
