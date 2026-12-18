local available<const> = require('game/relations').available
local kick<const> = require('game/kick')
local keeper_tags<const> = require('actors/goalkeeper/states').tags
local finishing<const> = require('content/finishing')
local pitch<const> = require('rules/pitch')
local geo<const> = require('game/geometry')
local aerial<const> = require('actors/footballer/aerial')

-- 2e8ec: one cursor per team, not one random receiver per tick.
local choose_receiver<const> = function(match, striker)
	local choices<const>: *u8 = striker.receivers
	local history<const> = match.history & 3
	local start<const> = match.pass_cursor[striker.side] + ((history == 1 or history == 2) and 1 or 0)
	local cursor
	striker.receiver = nil
	-- 2E932: DBRA advances only between attempts. Even on failure
	-- the next carrier inherits the fourth choice, not the fifth.
	for i = 0, 3 do
		cursor = (start + i) & 7
		local slot<const> = choices[cursor]
		local candidate<const> = match.players[striker.side * 11 + slot + 1]
		if candidate ~= striker and available(candidate) then
			striker.receiver = candidate
			break
		end
	end
	match.pass_cursor[striker.side] = cursor
	striker.held_ticks = 0
	striker.new_turn = false
end

-- The shot uses SUB.W, ADDI.B, then CMP.W. A pass compares only the low byte.
local shot<const> = function(match, striker, tick, heading, first_touch_bonus)
	local incoming<const> = striker.target
	local turn<const> = (incoming - heading) & 65535
	striker.facing, striker.target = incoming, heading
	-- 2FB86 reads the high byte of the field clock, unlike 2FB10.
	if striker.held_ticks == 0 and ((tick >> 8) & 7) <= first_touch_bonus + striker.conceded + match.round then
		local history<const> = match.history & 3
		aerial.begin(match, striker, tick, incoming, (history == 0 or history == 3) and (match.ball.z >> 16) >= 24)
	elseif ((turn & 0xff00) | ((turn + 32) & 255)) > 64 then
		striker.state_machines:dispatch('turn_to_shoot')
	else
		kick.shoot(match,striker,heading,striker.held_ticks>=16)
	end
end

local pass<const> = function(match, striker, tick, heading, reach, redirect)
	local incoming<const> = striker.target
	striker.facing, striker.target = incoming, heading
	local turn<const> = (incoming - heading + 32) & 255
	if not redirect and reach >= 0x1000 then
		-- 2EAA0..2EB00: test the unsigned span before limiting a pass.
		-- From round two a long cross skips even the first-touch volley.
		local forced<const> = reach >= 0x1500 and match.round >= 2
		local bonus<const> = math.abs(match.ball.x >>> 16) > 0x1000 and 3 or 0
		if forced or (tick & 15) + 1 < match.round + striker.conceded + bonus then
			if not forced and striker.held_ticks == 0 then
				aerial.begin(match, striker, tick, incoming, match.ball.speed >= 16 and (match.ball.z >> 16) >= 16)
			elseif turn > 64 then
				striker.state_machines:dispatch('turn_to_shoot')
			else
				kick.shoot(match,striker,heading,false)
			end
			return
		end
	end
	striker.pass_speed = 32 + match.round
	striker.pass_reach = math.min(reach, 0x1500)
	if reach <= 0x800 and (heading & 127) == 0 and ((incoming - heading + 0x90) & 255) <= 0x20 then
		kick.backheel(match,striker,striker.x,striker.y)
	elseif turn > 64 then
		striker.state_machines:dispatch('turn_to_pass')
	else
		striker.state_machines:dispatch('aim_pass')
	end
end

-- 2F84A / 30630: round indices 0 and 1 force a carry on first contact.
local first_touch_pass<const> = function(round, tick)
	if round < 2 then return false end
	if round == 2 then return (tick & 3) == 0 end
	if round == 3 then return (tick & 3) ~= 0 end
	if round <= 5 then return (tick & 7) ~= 0 end
	return round == 7 or (tick & 15) ~= 0
end

-- 2E954: skip the ball carrier in the distance order. A redirect
-- advances the team cursor but cannot turn into a long shot.
local find_receiver<const> = function(match, striker, blocked, second)
	local other<const> = second and (second.bearing + 16) & 0xe0
	local ranks<const> = match.ranks[striker.side]
	for i = 2, #ranks do
		local player<const> = ranks[i]
		if player.distance >= 0x300 and player.distance <= 0x800 then
			local lane<const> = (player.bearing + 16) & 0xe0
			if lane ~= blocked and lane ~= other then
				match.pass_cursor[striker.side] = (match.pass_cursor[striker.side] + 1) & 7
				return player
			end
		end
	end
end

-- 2E9D4 goes directly to the passing pivot, even at short range.
local pass_to_goal<const> = function(match, striker)
	local goal_x<const> = striker.side == 0 and -pitch.goal_line or pitch.goal_line
	local heading<const> = geo.polar(goal_x - striker.x, 0xe80 - striker.y)
	striker.last_receiver = -1
	striker.facing, striker.target = striker.target, (heading + 16) & 0xe0
	striker.pass_reach, striker.pass_speed = 0x1500, 34 + match.round
	striker.state_machines:dispatch(((striker.facing - striker.target + 32) & 255) > 64 and 'turn_to_pass' or 'aim_pass')
end

-- 2F80C / 305F2. The carrier first checks pressure
-- in midfield, then the keeper's actual lane and distance in the box.
local decide<const> = function(match, striker, tick)
	if striker.new_turn then choose_receiver(match, striker) end
	local receiver = striker.receiver
	local redirect = false
	local depth<const> = striker.side == 0 and -striker.x or striker.x
	if depth + (match.rng & 255) < 0x1200 then
		if not receiver or receiver.slot == striker.last_receiver then return false end
		if striker.held_ticks == 0 and not first_touch_pass(match.round & 7, tick) then return false end
		local opponent<const> = match.ranks[1 - striker.side][1]
		-- 2F8D0 / 306B6: a committed defender cannot force a pass.
		local pressured = false
		if opponent and available(opponent) then
			-- 2F906 / 306EC: SUB.W, ADDI.B and then CMP.W retain the borrow.
			local angle<const> = opponent.bearing - striker.target
			local limit<const> = (angle < 0 or ((angle + 64) & 255) > 128) and 0x280 or 0x430
			pressured = opponent.distance <= math.min(limit, 0x70 + 8 * ((tick & 7) + match.difficulty + 4 * (2 * match.round + striker.conceded)))
		end
		if not pressured then
			if striker.slot <= match.teams[striker.side].carry_role_limit then return false end
			local dx<const>, dy<const> = striker.aim_x - (match.ball.x >>> 16), striker.aim_y - (match.ball.y >>> 16)
			if dx * dx + dy * dy <= 0x640000 and receiver.distance > 0xa00 + 8 * (match.difficulty + match.round + striker.conceded) then return false end
		elseif match.round >= 4 then
			local blocked<const> = (opponent.bearing + 16) & 0xe0
			if (receiver.bearing + 16) & 0xe0 == blocked then
				receiver = find_receiver(match, striker, blocked, match.ranks[1 - striker.side][2])
				if not receiver then
					pass_to_goal(match, striker)
					return true
				end
				redirect = true
			end
		end
	else
		local keeper<const> = match.teams[1 - striker.side].goalkeeper
		local aim_low<const> = keeper.y < finishing.keeper_top or
			(keeper.y < finishing.keeper_bottom and striker.y >= finishing.centre_line)
		local aim_y<const> = (aim_low and finishing.lower_target or finishing.upper_target) + (match.rng & 511) - 256
		local dx<const> = (striker.side == 0 and -finishing.goal_depth or finishing.goal_depth) - striker.x
		local dy<const> = aim_y - striker.y
		local heading<const> = geo.polar(dx, dy)

		-- A keeper already diving cannot close the shooting lane. On the
		-- rebound, the angle of the shot sets the first-touch window.
		if keeper:has_tag(keeper_tags.save_committed) then
			local bonus<const> = (dx < 0 and finishing.westward or 0) + (dy < 0 and finishing.northward or 0)
				+ (math.abs(dy) > math.abs(dx) and finishing.steep or 0)
			shot(match, striker, tick, heading, bonus)
			return true
		end

		local bearing<const>, distance<const> = geo.polar(keeper.x - striker.x, keeper.y - striker.y)
		local middle<const> = striker.y > finishing.central_top and striker.y < finishing.central_bottom
		local open_lane<const> = ((bearing - heading + finishing.cover_angle) & 255) > 2 * finishing.cover_angle
		if open_lane or distance < finishing.close_range or
			(middle and ((depth >= finishing.first_time_depth and striker.held_ticks == 0) or (tick & 127) >= finishing.shoot_from)) then
			shot(match, striker, tick, heading, distance)
			return true
		end
		if (not middle or (tick & 127) < 32) and depth < 0x1300 + (tick & 0x2ff) then return false end
		if not receiver or (match.rng & 3) ~= 0 or receiver.slot == striker.last_receiver then
			striker.last_receiver = -1
			local target_y<const> = (match.rng & 0x2ff) + 0xf80
			local pass_down<const> = striker.y <= finishing.centre_line
			local span<const> = pass_down and target_y - striker.y or striker.y - target_y
			pass(match, striker, tick, pass_down and 64 or 192, math.max(0x800, (2 * span) & 65535))
			return true
		end
	end
	-- 2ea5e: retain the incoming direction through the passing pivot.
	striker.last_face = striker.target
	striker.last_receiver = receiver.slot
	pass(match, striker, tick, (receiver.bearing + 0x90) & 0xe0, math.max(0x600, math.min(0x1400, receiver.distance * 2)), redirect)
	return true
end
local s16<const> = require('game/words').signed16

-- 2F964 / 2EC14: the first defender selects a row, the second a column.
-- 2ED32: close pressure uses another steering table and a faster stride.
local start_carry<const> = function(match, player, tick)
	player.last_receiver = -1
	local receiver<const> = player.receiver
	local heading = (receiver and receiver.distance <= 0xe00 and player.slot > match.teams[player.side].carry_role_limit) and (receiver.bearing + 16) & 0xe0 or (player.side == 0 and 0 or 128)
	local defenders<const> = match.ranks[1 - player.side]
	local opponent<const> = defenders[1]
	local margin<const> = 8 * (match.difficulty + player.conceded)
	local close<const> = match.round >= 2 and opponent and opponent.distance <= 0x240 + margin
	local reach<const> = (close and 0x300 or 0x600) + margin
	player.carry_boost = close and 2 or 0
	if opponent and available(opponent) and opponent.distance <= reach then
		local sector<const> = (((opponent.bearing + 16) & 0xe0) - heading) & 255
		local column = 4
		if close or match.round >= 3 then
			local second<const> = defenders[2]
			if second and second.distance <= reach then
				column = ((second.bearing + 16 - heading) & 255) >> 5
			end
		end
		local evade<const>: *u16 = close and geo.close_evade or geo.evade
		local steer = s16(evade[(sector >> 2) + column])
		-- 2EC80: BTST on the high byte of the existing random word.
		if steer < 0 then steer = (match.rng & 0x100) ~= 0 and 64 or 192 end
		heading = (heading + steer) & 255
	end
	player.target = (heading + 128) & 255
	player.run_left = math.max(5, 19 - (((((tick & 7) + match.difficulty) >>> 1) + player.conceded + match.round) >>> 1))
	return '/carry'
end

return { decide = decide, start_carry = start_carry }
