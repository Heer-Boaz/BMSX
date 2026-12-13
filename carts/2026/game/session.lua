local fsm_component<const> = require('cartlib/fsm/fsm_component')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local custom_visual<const> = require('cartlib/component/custom_visual_component')
local group<const> = require('cartlib/world/tick_group')
local clock<const> = require('cartlib/clock')
local input<const> = require('cartlib/input/input')
local apu<const> = require('cartlib/apu')
local phase<const> = require('rules/match_phase')
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local cabinet<const> = require('game/cabinet')
local pitch<const> = require('video/pitch')

local session<const> = {}
setmetatable(session, { __index = world_object })

function session.register()
	cabinet.register()
	prefab.define({
		def_id = 'session',
		class = session,
		defaults = {buttons=0, keys=0, credits=0, rng=0, clock=0},
		components = {
			fsm_component.factory({'cabinet'}),
			custom_visual.factory({ id_local = 'screen', draw = pitch.draw }),
		},
	})
end

-- The two cabinet switch banks share one latched input sample.
local actions<const> = {'move_up','move_down','move_left','move_right','shoot','pass','coin','join'}
local read_switches<const> = function()
	local keys = 0
	for port = 1, 2 do
		for i = 1, 8 do
			if input.is_action_pressed(port, clock.gameplay, actions[i]) then
				keys = keys | (1 << ((port-1)*8+i-1))
			end
		end
	end
	tournament.buttons = keys
	if tournament.current.phase >= phase.field_entry then stands.update(apu.sample_sequence()) end
end

local play_audio<const> = function()
	local now<const> = apu.sample_sequence()
	music.band.update(now)
	if tournament.current.phase == phase.goal_celebration then music.announcer.update(now) end
end

-- The cabinet drives a field turn, not a simultaneous update of all FSMs.
-- A receiver may already have taken his turn when the pass reaches him.
local sessions<const> = require('cartlib/world/world').active_definition_view('session')
session.gameplay_tick = {
	group = group.gameplay, clock_source = clock.gameplay,
	update = function()
		local directors<const> = sessions.objects
		for i=1,#directors do directors[i].state_machines:update_clock(clock.gameplay) end
	end,
}
session.controls_tick = { group = group.input, clock_source = clock.gameplay, update = read_switches }
session.audio_tick = { group = group.animation, clock_source = clock.frame, update = play_audio }

return session
