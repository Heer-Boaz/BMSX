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

function session:initialize()
	self.current = cabinet.enter(0,0,0,0)
	self.redraw = true
end

function session.register()
	prefab.define({
		def_id = 'session',
		class = session,
		components = {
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

local play<const> = function()
	local changed<const>, replacement<const> = cabinet.advance(tournament.current, tournament.buttons)
	if replacement then tournament.current = replacement end
	tournament.redraw = changed
end

local play_audio<const> = function()
	local now<const> = apu.sample_sequence()
	music.band.update(now)
	if tournament.current.phase == phase.goal_celebration then music.announcer.update(now) end
end

session.controls_tick = { group = group.input, clock_source = clock.gameplay, update = read_switches }
session.gameplay_tick = { group = group.gameplay, clock_source = clock.gameplay, update = play }
session.audio_tick = { group = group.animation, clock_source = clock.frame, update = play_audio }

return session
