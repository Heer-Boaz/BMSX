module<entry>
local world<const> = require('cartlib/world/world')
local display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
local input<const> = require('cartlib/input/input')
local session<const> = require('game/session')
local pitch<const> = require('video/pitch')

display.reset_320x240_arcade()
world.configure(require('world_module'))
session.register()
pitch.init()
-- Port numbers distinguish gamepads; the keyboard has one shared bitmap.
-- Cabinet action names deliberately do not inherit overlapping default keys.
local pads<const> = {move_up={'up'},move_down={'down'},move_left={'left'},move_right={'right'},shoot={'a'},pass={'b'},coin={'rb'},join={'start'},coach={'lb'},special={'x'}}
input.add_player(1)
input.push_context(1,'cabinet',{move_up={'ArrowUp'},move_down={'ArrowDown'},move_left={'ArrowLeft'},move_right={'ArrowRight'},
	shoot={'KeyX'},pass={'KeyC'},coin={'Digit5'},join={'Digit1'},coach={'KeyV'},special={'KeyZ'}},pads)
input.add_player(2)
input.push_context(2,'cabinet',{move_up={'KeyW'},move_down={'KeyS'},move_left={'KeyA'},move_right={'KeyD'},
	shoot={'KeyF'},pass={'KeyG'},coin={'Digit6'},join={'Digit2'},coach={'KeyH'},special={'KeyR'}},pads)
local director<const> = world.spawn('session')
world.start()
world.render()
tournament = director

-- Each physical frame is one world tick. A long transfer can span
-- several edges; advance those frames before presenting the newest page.
local frame = vblank.wait()
while true do
	local edge<const> = vblank.wait(frame)
	local redraw = false
	repeat
		world.update()
		redraw = redraw or director.redraw
		frame = frame + 1
	until frame == edge
	if redraw then world.render() end
end
