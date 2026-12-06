module<entry>
local display<const> = require('cartlib/gx/display')
local gpu<const> = require('cartlib/gx/gpu')
local vram<const> = require('cartlib/gx/vram')
local vblank<const> = require('cartlib/gx/vblank')
local apu<const> = require('cartlib/apu')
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
input.add_player(1)
-- Dedicated cabinet switches. Select is the Libretro host's shortcut
-- modifier; leave it to the host. 5 / 1 are the usual arcade keyboard inputs.
input.push_context(1,'cabinet',{coin={'Digit5'},p1_start={'Digit1'}},{coin={'rb'},p1_start={'start'}})
local actions<const> = {'up','down','left','right','a','b','coin','p1_start'}
intcup94=cabinet.enter(0,0)
pitch.present(intcup94,back);display.origin(back);front,back=back,front
-- Establish the input / arcade-clock phase at a display edge, not at
-- whichever sample happens to finish uploading the initial scene.
vblank.wait()
local schedule<const> = ticks.new(apu.sample_sequence())
while true do
	vblank.wait()
	input.advance_frame()
	*input_control=icu.sample_next_vblank
	local keys=0
	for i=1,8 do
		if input.is_action_pressed(1,clock.frame,actions[i]) then keys=keys|(1<<(i-1)) end
	end
	local redraw=false
	local now<const> = apu.sample_sequence()
	stands.update(now)
	while now-schedule.deadline>=0 do
		local changed<const>,next_match<const> = cabinet.advance(intcup94,keys)
		if next_match then intcup94=next_match end
		if changed then redraw=true end
		ticks.next(schedule)
	end
	if redraw then pitch.present(intcup94,back);display.origin(back);front,back=back,front end
end
