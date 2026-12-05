local scenario<const> = require('scenarios/victim')
local reaction<const> = require('game/reaction')
local timing<const> = require('game/tick_clock')

-- Independent MC68020 execution, victim_oracle.py (the full sprite-helper
-- cut). One rolling fingerprint per 16 scheduler intervals and at the JMP.
local neutral<const> = { 0x81d11316, 0x67f721cd, 0xafc77457, 0xc81be857, 0xae06bc57, 0xf05fd057, 0x22ffe457, 0xa3371857, 0x4c58ec57, 0x21cbec67, 0x2d41f177, 0x15c8b0b7, 0x341555de }
local owned_west<const> = { 0xa6172ac5, 0xb1509e57, 0x81eeac2c, 0xd857afac, 0x921ba651 }
local short_north<const> = { 0xce23652e, 0x833d7bbb, 0x0fa9cc30, 0xd041e070, 0x2b142871 }

local verify<const> = function(s, count, expected)
	local h = 0x811c9dc5
	local a<const>, b<const> = s.actor, s.ball
	for tick = 1, count do
		assert(s.boundary ~= 0x14ba8, 'early jump to player initialization')
		reaction.advance(s)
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
		h = (h ~ a.rise_pose) * 0x1000193
		h = (h ~ a.pending) * 0x1000193
		h = (h ~ b.flags) * 0x1000193
		h = (h ~ b.age) * 0x1000193
		h = (h ~ b.curve) * 0x1000193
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
		h = (h ~ s.boundary) * 0x1000193
		if tick % 16 == 0 or tick == count then
			assert(h == expected[(tick + 15) // 16], string.format('68020 divergence at interval %d: %08x', tick, h))
		end
	end
	assert(s.boundary == 0x14ba8, 'no tail JMP')
end

return {
	kind = 'unit',
	tests = {
		neutral_victim = function()
			verify(scenario.new(), 194, neutral)
		end,
		owned_ball_and_west_facing_family = function()
			local s<const> = scenario.new()
			s.actor.heading, s.actor.recovery_delay, s.match_state = 0x80, 0, 0
			s.actor.flags = s.actor.flags | 0x40
			s.ball.flags, s.ball.age, s.ball.curve = 0xfd10, 99, 255
			verify(s, 74, owned_west)
		end,
		negative_heading_and_short_recovery = function()
			local s<const> = scenario.new()
			s.actor.heading, s.actor.recovery_delay, s.match_state = 0xffc0, 1, 0
			verify(s, 75, short_north)
		end,
		game_clock_crosses_sample_word_wrap = function()
			local origin<const> = 0x7ffffff0
			local c<const> = timing.new(origin)
			local n = 0
			for i = 1, 60 do
				local now<const> = origin + i*735 -- 60 displays, one APU second
				while now - c.deadline >= 0 do timing.next(c); n = n + 1 end
			end
			assert(n == 58 and c.deadline - origin == 44143)
		end,
	},
}
