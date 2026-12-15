require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')

-- Follow a loose ball, then change which side is attacking. Measure the
-- first run and the first step back into shape without driving the AI.
local track<const> = function(turnover, support, cover, start, restart, final_x)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	local player<const>, ball<const> = match.players[12], match.ball
	match.flow:transition_to('/open_play')
	match.teams[1].count = support and 1 or 0
	match.ranks[1][1] = cover and match.players[14] or player
	match.ranks[1][2] = match.players[15]
	if cover then player.role = 9 end
	player.x, player.y, player.screen_x = 0, 0xe80, 0
	player.facing, player.target, player.bearing, player.distance = 0, 0, 0, 0x1000
	ball.x, ball.y, ball.flags, ball.speed = 0x1000 << 16, 0xe80 << 16, 0, 0
	local first, resume = -1, -1
	for tick = 0, 55 do
		if tick == turnover then ball.flags = 1 end
		match.tick = tick
		local x<const>, y<const> = player.x, player.y
		player:update(match, match.field_clock + tick)
		if player.x ~= x or player.y ~= y then
			if first < 0 then first = tick end
			if tick >= turnover and resume < 0 then resume = tick end
		end
	end
	assert(first == start and resume == restart)
	assert(player.x == final_x and player.y == 0xe80)
end

-- Let the first defender close on a stationary ball carrier. Both
-- command choices must dislodge the ball, even inside sliding distance.
local possession<const> = require('services/possession')
local rank<const> = require('game/relations').rank
local close_down<const> = function(random_word)
	local match<const> = field(cup.new(19, 0, 0), 6, 1, 3, 0)
	match.flow:transition_to('/open_play')
	local defender<const>, carrier<const> = match.players[12], match.players[1]
	defender.x, defender.y, defender.facing, defender.target = 0, 0xe80, 0, 0
	carrier.x, carrier.y, carrier.facing = 768, 0xe80, 128
	match.ball.x, match.ball.y, match.ball.speed = carrier.x << 16, carrier.y << 16, 0
	possession.take_contact(carrier, match)
	match.rng = random_word
	for tick=0,80 do
		match.tick = tick
		rank(match, match.ranks, carrier.x, carrier.y, true)
		defender:update(match, match.field_clock + tick)
		carrier:resume_action()
		if not carrier.has_ball then return end
	end
	error('defender ran past the carrier')
end

return { kind = 'unit', tests = {
	close_challenge = function() close_down(31) end,
	close_grapple = function() close_down(0) end,
	wait_turnover = function() track(3, false, false, 23, 23, 957) end,
	press_turnover = function() track(28, false, false, 23, 40, 604) end,
	support_turnover = function() track(3, true, false, 0, 15, 1273) end,
	cover_turnover = function() track(21, true, true, 16, 21, 1155) end,
} }
