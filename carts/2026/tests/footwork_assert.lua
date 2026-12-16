require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local aerial<const> = require('actors/footballer/aerial')
local challenges<const> = require('actors/footballer/challenges')

-- Compare every visible pose, height, position and ball release against
-- the pre-migration cart (093864a34), not a new arcade capture.
local first_touch<const> = function(heading, incoming, tick, duration, release, expected)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, ball<const> = match.players[1], match.ball
	match.owner, player.has_ball = player, true
	player.target, player.facing = heading, incoming
	ball.flags, ball.z = 0x8000, 0x800123
	aerial.begin(match, player, tick, incoming, true)
	local digest, contact = 0x811c9dc5, -1
	for turn = 0, 150 do
		if turn > 0 and not player:resume_action() then
			assert(turn == duration and contact == release and digest == expected, 'first touch '..turn..'/'..contact..'/'..digest)
			return
		end
		player:publish_pose()
		if not player.has_ball and contact < 0 then contact = turn end
		digest = ((digest ~ player.x) * 16777619 ~ player.y) * 16777619
		digest = ((digest ~ player.graphic) * 16777619 ~ player.draw_z) * 16777619
		digest = ((digest ~ ball.x) * 16777619 ~ ball.y) * 16777619
		digest = ((digest ~ ball.z) * 16777619 ~ ball.flags) * 16777619
		digest = ((digest ~ ball.heading) * 16777619 ~ ball.vz) * 16777619
	end
	error('first touch did not finish')
end

local advance<const> = require('game/match').advance

return { kind = 'unit', phase_cycles = { keep_ups = 90000000, third_touch = 90000000 }, tests = {
	keep_ups = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		match.rng = 0x908e
		local ball<const> = match.ball
		for tick = 0x94e, 2749 do
			advance(match, tick < 2606 and 0 or (tick < 2622 and 8 or 16))
			if tick == 2640 then
				assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 == 257)
			elseif tick == 2670 then
				assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 == 386)
			elseif tick == 2700 then
				-- France has taken the ball. Holding X through the handoff
				-- must not trigger a new tackle by the next USA player.
				assert(match.owner.has_ball and match.owner.side == 1 and ball.speed > 0)
			end
		end
		assert(match.owner.has_ball and match.owner.side == 0 and ball.z >> 16 > 256)
	end,
	third_touch = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		match.rng = 0x908e
		local ball<const> = match.ball
		for tick = 0x94e, 2723 do
			advance(match, tick < 2606 and 0 or (tick < 2666 and 4 or 16))
		end
		-- The third touch reverses the draw-back while retaining possession.
		local before<const> = ball.x
		assert(ball.vz < 0 and ball.vx < 0)
		advance(match, 16)
		assert(match.owner.has_ball and match.owner.side == 0 and ball.x > before and ball.vz > 0)
	end,
	heel_pivot = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.target, player.command, player.has_ball = 128, 55, true
		challenges.pivot(player, 0, true)
		local start<const> = player.x
		for turn = 0, 9 do
			if turn > 0 then assert(player:resume_action()) end
			player:publish_pose()
			assert(player.graphic == 0x235 + (turn // 2) * 8)
		end
		assert(not player:resume_action() and player.x == start - 9 * player.dribble)
	end,
	pivot_cancel = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.target, player.command = 0, 59
		challenges.pivot(player, 64, false)
		assert(player:resume_action())
		local x<const> = player.x
		player.command = 55
		assert(not player:resume_action() and player.x == x and player.turn_graphic == 0)
	end,
	shadow_cancel = function()
		local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
		local player<const> = match.players[1]
		player.mark, player.mark_dist = match.players[12], 100
		player.mark.has_ball, player.mark.facing = true, 128
		player.mark.x, player.mark.y = player.x - 100, player.y
		player.facing, player.target, player.command = 32, 0, 59
		challenges.shadow(player, player.x, player.y)
		for turn = 1, 5 do assert(player:resume_action()) end
		assert(player.turn_graphic == 0x66c)
		local x<const> = player.x
		player.command = 55
		assert(not player:resume_action() and player.x == x - player.walk and player.turn_graphic == 0)
	end,
	short_volley = function() first_touch(0, 32, 0, 32, 8, -780146847) end,
	long_volley = function() first_touch(0, 32, 1, 41, 12, 1042905985) end,
	header = function() first_touch(0, 0, 0, 25, 15, 1349431753) end,
	falling = function() first_touch(0, 0, 1, 89, 5, -1042892741) end,
	heel = function() first_touch(96, 224, 0, 110, 12, -594532798) end,
	scissors_east = function() first_touch(32, 160, 90, 42, 23, 1401517114) end,
	scissors_west = function() first_touch(128, 0, 90, 42, 23, -363312682) end,
	overhead = function() first_touch(0, 128, 180, 109, 17, -1478842463) end,
	turning = function() first_touch(0, 96, 0, 100, 10, 1638685926) end,
	twisting = function() first_touch(0, 96, 1, 105, 18, 2081326353) end,
} }
