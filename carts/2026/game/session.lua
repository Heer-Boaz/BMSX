local switches<const> = require('game/switches')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local custom_visual<const> = require('cartlib/component/custom_visual_component')
local group<const> = require('cartlib/world/tick_group')
local clock<const> = require('cartlib/clock')
local input<const> = require('cartlib/input/input')
local cabinet<const> = require('game/cabinet')
local pitch<const> = require('video/pitch')

local session<const> = {}
setmetatable(session, { __index = world_object })

function session:sample_menu()
	self.tick = self.tick + 1
	self.clock = (self.clock + 1) & 65535
	self.pressed = switches.sample(self, self.buttons)
end

function session.register()
	cabinet.register()
	prefab.define({
		def_id = 'session',
		class = session,
		defaults = {attract_cycle=0, buttons=0, keys=0, credits=0, pending_chimes=0, chime_wait=0, rng=0, clock=0},
		components = {
			timeline_component.new,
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
		-- C is separate from the coin switch in the F3 input bank.
		if input.is_action_pressed(port,clock.gameplay,'special') then keys=keys|(1<<(15+port)) end
		-- The coach is a local match input, not a ninth cabinet switch.
		if input.is_action_just_pressed(port, clock.gameplay, 'coach') and tournament.current ~= tournament then
			tournament.current.state_machines:dispatch('coach_order', port - 1)
		end
	end
	tournament.buttons = keys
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

return session
