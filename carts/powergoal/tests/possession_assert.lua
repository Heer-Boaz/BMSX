local held8<const> = require('scenarios/held8')
local action<const> = require('game/possession_action')

-- From executing the unchanged selector/BSR/RTS and both complete render
-- helpers in special_oracle.py, not a series of inputs fed to the task.
local held<const> = { 0x7565e0a0, 0xb0b14cb7, 0x8b63e18f }
local loss<const> = { 0x966293a0, 0x58ec97ab, 0xef14a93c }

local verify<const> = function(s, lose_ball, expected)
	local a<const>, b<const> = s.actor, s.ball
	s.boundary = action.select_action(a)
	assert(s.boundary == 0x15dc4 and a.selection == 0)
	local h = 0x811c9dc5
	for tick = 1, 43 do
		if lose_ball and tick == 7 then b.flags = b.flags & 0x7fff end
		action.advance(s)
		h = (h ~ a.flags) * 0x1000193
		h = (h ~ a.x) * 0x1000193
		h = (h ~ a.y) * 0x1000193
		h = (h ~ a.height) * 0x1000193
		h = (h ~ a.speed) * 0x1000193
		h = (h ~ a.moved_speed) * 0x1000193
		h = (h ~ a.heading) * 0x1000193
		h = (h ~ a.facing) * 0x1000193
		h = (h ~ a.phase) * 0x1000193
		h = (h ~ a.impulse) * 0x1000193
		h = (h ~ a.ball_impulse) * 0x1000193
		h = (h ~ a.selection) * 0x1000193
		h = (h ~ a.kick_state) * 0x1000193
		h = (h ~ a.action_state) * 0x1000193
		h = (h ~ b.flags) * 0x1000193
		h = (h ~ b.x) * 0x1000193
		h = (h ~ b.y) * 0x1000193
		h = (h ~ b.z) * 0x1000193
		h = (h ~ a.cache_x) * 0x1000193
		h = (h ~ a.cache_y) * 0x1000193
		h = (h ~ a.cache_zoom) * 0x1000193
		h = (h ~ a.cache_y_sort) * 0x1000193
		h = (h ~ a.cache_scale) * 0x1000193
		h = (h ~ s.body) * 0x1000193
		h = (h ~ s.body_x) * 0x1000193
		h = (h ~ s.body_y) * 0x1000193
		h = (h ~ s.body_zoom) * 0x1000193
		h = (h ~ s.shadow) * 0x1000193
		h = (h ~ s.shadow_x) * 0x1000193
		h = (h ~ s.shadow_y) * 0x1000193
		h = (h ~ s.shadow_zoom) * 0x1000193
		h = (h ~ s.sound) * 0x1000193
		h = (h ~ s.second_sound) * 0x1000193
		h = (h ~ s.boundary) * 0x1000193
		if tick % 16 == 0 or tick == 43 then
			assert(h == expected[(tick+15) // 16], string.format('68020 divergence at interval %d: %08x',tick,h))
		end
	end
	assert(s.boundary == 0x14c10)
end

return {
	kind = 'unit',
	tests = {
		held_right_possession_action = function()
			verify(held8.new(), false, held)
		end,
		losing_possession_during_the_action = function()
			local s<const> = held8.new()
			s.actor.heading, s.actor.kick_state, s.actor.action_state = 0xf8, 0xa582, 0x1234
			verify(s, true, loss)
		end,
		human_selector_keeps_the_ordinary_path_until_owned = function()
			local a<const> = held8.new().actor
			a.flags = a.flags & 0xffbf
			assert(action.select_action(a) == 0x14c44 and a.selection == 2)
			a.flags, a.selection = a.flags | 0x40, 0x8600
			assert(action.select_action(a) == 0x14c44 and a.selection == 0x8600)
			a.selection = 0x8601
			assert(action.select_action(a) == 0x15cce and a.selection == 0)
			a.selection = 3
			assert(action.select_action(a) == 0x15f10 and a.selection == 0)
		end,
	},
}
