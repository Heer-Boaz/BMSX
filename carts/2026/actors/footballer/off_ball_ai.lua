local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local combat<const> = require('actors/footballer/duels')
local attack<const> = require('actors/footballer/attack_ai')
local choose_lane<const> = require('game/formation').choose

local movement<const> = require('actors/footballer/positioning')
local stand<const>,position<const> = movement.stand,movement.position

-- 2f07e..2f340. A draw occurs on entry, including when a lane is
-- unchanged. The jittered destination, not an entire formation, persists.
local formation<const> = function(match, player)
	local ball<const> = match.ball
	-- 2F07E: the formation follows a pass destination through tick zero.
	-- The two receivers stop chasing that mark one turn earlier.
	if ball.flags & 0xa000 == 0x2000 and ball.land_ticks >= 0 then
		choose_lane(match, player, ball.land_x, ball.land_y, true)
	else
		choose_lane(match, player, ball.x >>> 16, ball.y >>> 16, true)
	end
	local sx <const> = player.screen_x
	player.boost = (player.defending and player.defend_bonus or player.attack_bonus) + ((sx < -232 or sx >= 232) and 10 or 0)
	position(match, player, player.aim_x, player.aim_y, 32)
end

-- 2FC9A/2FCDA use the signed team axis, then an unsigned word test.
local screen_goal<const> = function(player,ball)
	local x<const> = ball.x >>> 16
	return ((player.side==0 and x or -x)&65535)>=0xa00
end

-- 2E456 / 2FC56: leave a nearby human in charge. If the human
-- cannot reach the ball, select just the first unoccupied teammate.
local help_human<const> = function(order,player)
	local first<const> = order[1]
	if not relations.committed(first) and first.distance<=0x380 then return false end
	for i=2,#order do
		local candidate<const> = order[i]
		if not candidate.control then return candidate==player end
	end
	return false
end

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
	elseif help_human(order,player) then
		if player.distance > 0x3c0 then return '/intercept' end
		stand(player)
		return
	end
	if player.slot == 9 and screen_goal(player,match.ball) then return '/cover_delay' end
	if player.pursuing then return '/recover' end
	formation(match, player)
end

-- 2FE2A compares the new bearing with the last completed run, not
-- the facing of a subsequent challenge. Both edges of the cone are in.
local chase<const> = function(player,held)
	if not player.pursuing then return '/watch' end
	if held and player.distance<=0x400 then
		local tolerance<const> = player.distance<=0x200 and 16 or 32
		if ((player.bearing-player.pursuit_heading+tolerance)&255)>2*tolerance then return '/brake' end
	end
	return '/press'
end

local defend<const> = function(match, player, tick)
	local ball<const> = match.ball
	local held<const> = ball.flags & ball_flags.held ~= 0
	local order<const> = match.ranks[player.side]
	local first<const> = order[1]==player
	-- 2fd6a: only the nearest defender contests a high loose ball.
	if first and not held and match.round>=2 and player.distance<=0xa0
		and ball.z>=0x1000000 and ball.z<0x3010000 then
		-- 2FD9E returns through 2FC14, not the pursuit continuation
		-- at 2FC1E. A missed header starts a new reaction window.
		player.target,player.pursuing=player.bearing,false
		player.state_machines:dispatch('contest_header')
		return
	end
	local pass<const> = not held and ball.flags&0x2000~=0 and ball.land_ticks>0
	if not first and match.round>=3 and player.slot==9 and screen_goal(player,ball) then
		return '/cover_delay'
	end
	-- 2FD46..2FD66: losing touch with a dribbler goes through 30078,
	-- just like losing the backup role. An active chase must end first.
	local withdraw
	if first and held then
		if ball.speed~=0 and player.distance>512 then
			local dx<const>,dy<const> = player.aim_x-(ball.x >>> 16),player.aim_y-(ball.y >>> 16)
			withdraw=dx*dx+dy*dy>0x640000
		end
	else
		withdraw=(pass and match.round<(first and 3 or 6))
			or (not first and (match.round<2 or not relations.backup(order,player,ball)))
	end
	if withdraw then
		if player.pursuing then return '/recover' end
		formation(match, player)
		return
	end
	if pass then
		local direct<const> = first and match.round>=6
		if not player.pursuing then return direct and '/watch_landing' or '/watch_lane' end
		return direct and '/landing' or '/lane'
	end
	if not first or not held then return chase(player,held) end
	if not player.pursuing then return '/watch' end
	local limit<const> = math.min(0x240, 0x11c + 4 * ((tick & 7) + match.difficulty + 2 * (player.conceded + 2 * match.round)))
	if player.distance <= limit and (ball.speed == 0 or
		(match.rng & 31) <= 2 * match.round + player.conceded + 24 - (match.round <= 1 and 8 or 0)) then
		player.target = (player.bearing + 16) & 0xe0
		-- 2eec2 issues active-low FFE0 (moving A) or FFDF (neutral B).
		-- 9ed6/A370 scans before selecting the same move as a human.
		local x<const>, y<const> = player:step_for_ai()
		relations.scan(match, player, x, y)
		if (match.rng & 31) >= player.challenge_skill then
			combat.tackle(player, x, y)
			return
		end
		if combat.try_duel(match, player, x, y, 15) then return end
	end
	return chase(player,held)
end

-- 2F7D0 / 2EEF8: clear the carrier's path, even if possession
-- changed during the wait for a passing lane to close.
local make_space<const> = function(match, player)
	if match.ball.flags & ball_flags.held ~= 0 and player.distance <= 512 then
		local heading<const> = (player.bearing + 128) & 255
		if (player.side == 0 and heading >= 64 and heading <= 192) or
			(player.side ~= 0 and (heading <= 64 or heading >= 192)) then
			local dx<const>, dy<const> = geo.vector(heading, 1280)
			player.aim_x = math.max(-0x1980, math.min(0x1980, match.owner.x + (dx >>> 16)))
			player.aim_y = math.max(0x180, math.min(0x1880, match.owner.y + (dy >>> 16)))
			player.boost = (player.defending and player.defend_bonus or player.attack_bonus) + ((player.screen_x < -232 or player.screen_x >= 232) and 10 or 0)
			position(match, player, player.aim_x, player.aim_y, 32)
			return
		end
		return '/hold_space'
	end
	formation(match, player)
end

-- 2E3B0: kick.pass fixes the landing ranks. The second runner
-- recalculates the approach from the moving ball every turn.
local offer_pass<const> = function(match, player)
	local ball<const> = match.ball
	if ball.flags & 0xa000 == 0x2000 and ball.land_ticks > 0 then
		local order<const> = match.landing[player.side]
		if order[1] == player or order[2] == player then
			player.aim_x = math.max(-0x1980, math.min(0x1980, ball.land_x))
			player.aim_y = math.max(0x180, math.min(0x1880, ball.land_y))
			player.pursuing = true
			if order[1] == player then
				player.primary_run=true
				player.boost = 4
				position(match, player, player.aim_x, player.aim_y, 32)
			else
				local heading<const> = geo.polar((ball.x >>> 16) - player.aim_x, (ball.y >>> 16) - player.aim_y)
				local dx<const>, dy<const> = geo.vector(heading, 768)
				player.boost = 2
				position(match, player, player.aim_x + (dx >>> 16), player.aim_y + (dy >>> 16), 64)
			end
			return
		end
	elseif ball.flags & ball_flags.held == 0 then
		local order<const> = match.ranks[player.side]
		if ball.speed<=0 and order[1].control then
			if help_human(order,player) then
				if player.distance>0x3c0 then movement.chase_loose(match,player,true)
				else stand(player) end
				return
			end
		elseif order[1]==player then
			movement.chase_loose(match,player,true)
			return
		elseif relations.backup(order,player,ball) then
			movement.chase_loose(match,player,false)
			return
		end
	end
	if player.pursuing then return '/release_lane' end
	return make_space(match, player)
end

-- 30390: join a flank before engaging. Once there, test the published
-- opponent at his current position, before scanning from the next step.
local escort<const> = function(match, player, leader)
	if player.in_position then
		local mx<const>, my<const> = relations.mark_pose(player)
		local heading<const>, distance<const> = geo.polar(mx-player.x, my-player.y)
		if distance <= 0x300 then
			-- 3057C submits FFD0 (moving B) to the normal duel selector.
			player.in_position = false
			player.target = heading
			local x<const>, y<const> = player:step_for_ai()
			relations.scan(match, player, x, y)
			return combat.try_duel(match, player, x, y, 0)
		end
	end

	local dx<const>, dy<const> = geo.vector(leader.guard_heading+player.flank, 384)
	local x, y = leader.x+(dx >>> 16), leader.y+(dy >>> 16)
	if player.in_position then
		player.boost = leader.walk+leader.boost-player.walk
		player.command = leader.command
		player.moving = leader.command&15 ~= 15
	else
		local heading<const>, distance<const> = geo.polar(x-player.x, y-player.y)
		player.moving = true
		if distance > 64 then
			player.target = heading
			player.boost = 56-(math.max(0,2048-distance) >>> 6)-player.walk
			x, y = player:step_for_ai()
		else
			player.in_position = true
		end
	end
	if player.in_position then
		player.target = leader.target
		player:turn_toward(leader.target)
	end
	relations.scan(match, player, x, y)
	player.x, player.y = x, y
end

local advance<const> = function(match, player, tick)
	-- 2E33C clears the previous stride before 303FC reserves the
	-- escort for another turn, including the turn it starts a duel.
	player.boost = 0
	-- 30390 runs after any ongoing duel. A shot keeps both escorts;
	-- a pass still in flight or a turnover disbands the pair.
	local pad<const> = player.escort
	if pad then
		local ball<const> = match.ball
		if (pad.left==player or pad.right==player) and not player.has_ball and ball.flags&1==player.side
			and not (ball.flags&0xa000==0x2000 and ball.land_ticks>0) then
			player.primary_run=true
			return escort(match, player, pad.leader)
		end
		player.escort=nil
		pad.left,pad.right,pad.leader=nil,nil,nil
	end
	if player.primary_run then player.primary_run=false end
	if player.attack.active_frame_work then
		player.attack:update()
		if player.attack.active_frame_work or player.footwork.active_frame_work then return end
	end
	local defending<const> = player.side ~= (match.ball.flags & 1)
	if player.defending ~= defending then
		-- 2FC14 / 30A20: the previous pass only limits this attack.
		if defending then player.last_receiver = -1 end
		player.pursuing = false
		player.defending = defending
	end
	local positioning<const> = player.positioning
	local releasing<const> = positioning.current_id=='release_lane'
	if positioning.active_frame_work then
		positioning:update()
		-- Completing a run frees this same turn for a new decision.
		if positioning.active_frame_work then return end
	end
	-- 2E352: each decision uses the other side's goals, not the margin.
	player.conceded = math.min(8,match.score.goals[1-player.side])
	local run
	-- 2E4F2 resumes at 2F7D0 before the next attack/defence decision.
	if releasing then
		run = make_space(match, player)
	elseif player.has_ball then
		player.pursuing=false
		-- 2F7E8: a human team keeps formation until the stick transfers.
		if match.teams[player.side].count>0 then
			formation(match,player)
			return
		end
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
