local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local scan<const> = require('game/relations').scan
local combat<const> = require('actors/footballer/duels')
local attack<const> = require('actors/footballer/attack_ai')
local choose_lane<const> = require('game/formation').choose

local stand<const> = require('actors/footballer/positioning').stand

-- 2e672 / 2e7d2: positioning runs and ball pursuit are different tasks.
local position<const> = function(match, player, x, y, stop)
	local heading<const>, distance<const> = geo.polar(x - player.x, y - player.y)
	if distance <= stop then stand(player); return end
	player.boost = player.boost + (math.min(distance, 640) - 640) // 64
	if ((heading - player.target + 3) & 255) > 6 then player.target = heading end
	player.x, player.y = player:step_for_ai()
	scan(match, player, player.x, player.y)
	local turn<const> = (player.target - player.facing) & 255
	if turn < 128 and player.turn_sign < 0 then
		player.turn_sign = 1
		if turn <= 64 then player.facing = player.last_face end
	elseif turn >= 128 and player.turn_sign >= 0 then
		player.turn_sign = -1
		if turn >= 192 then player.facing = player.last_face end
	end
	player.last_face = player.facing
	player.moving = true
end

-- 2f07e..2f340. A draw occurs on entry, including when a lane is
-- unchanged. The jittered destination, not an entire formation, persists.
local formation<const> = function(match, player)
	local ball<const> = match.ball
	choose_lane(match, player, ball.x // 65536, ball.y // 65536, true)
	local sx <const> = player.screen_x
	player.boost = (player.defending and player.defend_bonus or player.attack_bonus) + ((sx < -232 or sx >= 232) and 10 or 0)
	position(match, player, player.aim_x, player.aim_y, 32)
end

-- 2fc2e: on a human side, only the second defender can back up a
-- controlled teammate. A player just switched out waits in place.
local support<const> = function(match, player)
	if player.switch_wait > 0 then
		player.switch_wait = player.switch_wait - 1
		stand(player)
		return
	end
	local order<const> = match.ranks[player.side]
	local first<const> = order[1]
	if not first.control then
		if first == player or order[2] == player then return '/intercept' end
	elseif (first.duel.current_id == 'victim' or first.distance > 0x380) and order[2] == player then
		if player.distance > 0x3c0 then return '/intercept' end
		stand(player)
		return
	end
	if player.role == 9 and ((match.ball.x // 65536) & 65535) >= 0xa00 then return '/cover_delay' end
	if player.pursuing then return '/recover' end
	formation(match, player)
end

local defend<const> = function(match, player, tick)
	local ball<const> = match.ball
	local held<const> = ball.flags & ball_flags.held ~= 0
	if match.ranks[player.side][1] ~= player or (not held and ball.flags & 0x2000 ~= 0) then
		if player.pursuing then return '/recover' end
		formation(match, player)
		return
	end
	local dx<const>, dy<const> = player.aim_x - ball.x // 65536, player.aim_y - ball.y // 65536
	if held and ball.speed ~= 0 and dx * dx + dy * dy > 0x640000 and player.distance > 512 then
		formation(match, player)
		return
	end
	if not player.pursuing then return '/watch' end
	local limit<const> = math.min(0x240, 0x11c + 4 * ((tick & 7) + match.difficulty + 2 * (match.skill + 2 * match.round)))
	if held and player.distance <= limit and (ball.speed == 0 or
		(match.rng & 31) <= 2 * match.round + match.skill + 24 - (match.round <= 1 and 8 or 0)) then
		player.target = (player.bearing + 16) & 0xe0
		-- 2eec2 issues active-low FFE0 (moving A) or FFDF (neutral B).
		-- 9ed6/A370 scans before selecting the same move as a human.
		local x<const>, y<const> = player:step_for_ai()
		scan(match, player, x, y)
		if (match.rng & 31) >= player.challenge_skill then
			combat.tackle(player, x, y)
			return
		end
		if combat.try_duel(match, player, x, y, 15) then return end
	end
	return '/press'
end

-- Landing ranks and formation anchors are republished every turn.
-- Do not latch either as a multi-turn pursuit.
local offer_pass<const> = function(match, player)
	local ball<const> = match.ball
	if ball.flags & 0xa000 == 0x2000 and ball.land_ticks > 0 then
		local order<const> = match.landing[player.side]
		if order[1] == player or order[2] == player then
			player.aim_x = math.max(-0x1980, math.min(0x1980, ball.land_x))
			player.aim_y = math.max(0x180, math.min(0x1880, ball.land_y))
			player.pursuing = true
			if order[1] == player then
				player.boost = 4
				position(match, player, player.aim_x, player.aim_y, 32)
			else
				local heading<const> = geo.polar(ball.x // 65536 - player.aim_x, ball.y // 65536 - player.aim_y)
				local dx<const>, dy<const> = geo.vector(heading, 768)
				player.boost = 2
				position(match, player, player.aim_x + dx // 65536, player.aim_y + dy // 65536, 64)
			end
			return
		end
	end
	if player.pursuing then return '/recover' end
	if ball.flags & ball_flags.held ~= 0 and player.distance <= 512 then
		local heading<const> = (player.bearing + 128) & 255
		if (player.side == 0 and heading >= 64 and heading <= 192) or
			(player.side ~= 0 and (heading <= 64 or heading >= 192)) then
			local dx<const>, dy<const> = geo.vector(heading, 1280)
			player.aim_x = math.max(-0x1980, math.min(0x1980, match.owner.x + dx // 65536))
			player.aim_y = math.max(0x180, math.min(0x1880, match.owner.y + dy // 65536))
			player.boost = player.attack_bonus + ((player.screen_x < -232 or player.screen_x >= 232) and 10 or 0)
			position(match, player, player.aim_x, player.aim_y, 32)
			return
		end
		return '/hold_space'
	end
	formation(match, player)
end

local advance<const> = function(match, player, tick)
	if player.attack.active_frame_work then
		player.attack:update()
		if player.attack.active_frame_work or player.footwork.active_frame_work then return end
	end
	local defending<const> = player.side ~= (match.ball.flags & 1)
	player.boost = 0
	if player.defending ~= defending then
		player.pursuing = false
		player.defending = defending
	end
	local positioning<const> = player.positioning
	if positioning.active_frame_work then
		positioning:update()
		-- Completing a run frees this same turn for a new decision.
		if positioning.active_frame_work then return end
	end
	local run
	if player.has_ball then
		if attack.decide(match, player, tick) then return end
		run = attack.start_carry(match, player, tick)
	elseif not defending then
		run = offer_pass(match, player)
	elseif match.teams[player.side].count > 0 then
		run = support(match, player)
	else
		run = defend(match, player, tick)
	end
	if run then positioning:transition_to(run) end
end

return { advance = advance }
