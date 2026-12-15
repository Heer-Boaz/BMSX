local keeper_tags<const> = require('actors/goalkeeper/states').tags
local finishing<const> = require('content/finishing')
local geo<const> = require('game/geometry')
local aerial<const> = require('actors/footballer/aerial')

-- 2e8ec: one cursor per team, not one random receiver per tick.
local choose_receiver<const> = function(match, striker)
	local choices<const>: *u8 = striker.receivers
	local history<const> = match.history & 3
	local cursor = match.pass_cursor[striker.side]
	if history == 1 or history == 2 then cursor = cursor + 1 end
	striker.receiver = nil
	for i = 0, 3 do
		cursor = cursor & 7
		local slot<const> = choices[cursor]
		local candidate<const> = match.players[striker.side * 11 + slot + 1]
		if candidate ~= striker and candidate.duel.current_id ~= 'victim' and not candidate.sent_off then
			striker.receiver = candidate
			break
		end
		cursor = cursor + 1
	end
	match.pass_cursor[striker.side] = cursor & 7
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
	elseif striker.held_ticks < 16 then
		striker.facing = heading
		striker.state_machines:dispatch('shoot_now')
	else
		striker.facing = heading
		striker.state_machines:dispatch('running_shot')
	end
end

local pass<const> = function(match, striker, tick, heading, reach)
	local incoming<const> = striker.target
	striker.facing, striker.target = incoming, heading
	striker.pass_reach = math.min(reach, 0x1500)
	local turn<const> = (incoming - heading + 32) & 255
	local bonus<const> = math.abs(match.ball.x // 65536) > 0x1000 and 3 or 0
	if reach >= 0x1000 and (tick & 15) + 1 < match.round + striker.conceded + bonus then
		if striker.held_ticks == 0 then
			aerial.begin(match, striker, tick, incoming, match.ball.speed >= 16 and (match.ball.z >> 16) >= 16)
		elseif turn > 64 then
			striker.state_machines:dispatch('turn_to_shoot')
		else
			striker.facing = heading
			striker.state_machines:dispatch('shoot_now')
		end
	elseif reach <= 0x800 and (heading & 127) == 0 and ((incoming - heading + 0x90) & 255) <= 0x20 then
		striker.state_machines:dispatch('backheel')
	elseif turn > 64 then
		striker.state_machines:dispatch('turn_to_pass')
	else
		striker.state_machines:dispatch('aim_pass')
	end
end

-- 2f80c..2fbf8, first-round USA/FRA. The carrier first checks pressure
-- in midfield, then the keeper's actual lane and distance in the box.
local decide<const> = function(match, striker, tick)
	if striker.new_turn then choose_receiver(match, striker) end
	local receiver<const> = striker.receiver
	local depth<const> = striker.side == 0 and -striker.x or striker.x
	if depth + (match.rng & 255) < 0x1200 then
		if striker.held_ticks == 0 or not receiver or receiver.role == striker.last_receiver then return false end
		local opponent<const> = match.ranks[1 - striker.side][1]
		local pressure_range = math.min(0x430, 0x70 + 8 * ((tick & 7) + match.difficulty + 4 * (2 * match.round + striker.conceded)))
		if opponent and ((opponent.bearing - striker.target + 64) & 255) > 128 then pressure_range = math.min(0x280, pressure_range) end
		if not opponent or opponent.duel.current_id == 'victim' or opponent.distance > pressure_range then
			if striker.role <= 3 then return false end
			local dx<const>, dy<const> = striker.aim_x - match.ball.x // 65536, striker.aim_y - match.ball.y // 65536
			if dx * dx + dy * dy <= 0x640000 and receiver.distance > 0xa00 + 8 * (match.difficulty + match.round + striker.conceded) then return false end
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
		if not receiver or (match.rng & 3) ~= 0 or receiver.role == striker.last_receiver then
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
	striker.last_receiver = receiver.role
	pass(match, striker, tick, (receiver.bearing + 0x90) & 0xe0, math.max(0x600, math.min(0x1400, receiver.distance * 2)))
	return true
end
local s16<const> = require('game/words').signed16
local evade<const>: *u16 = geo.evade

local attack_heading<const> = function(player, heading)
	if (player.y <= 0x2a0 and heading > 128) or (player.y >= 0x1760 and heading < 128) then
		if (heading & 127) == 64 then heading = player.side == 0 and 128 or 0 else heading = (heading + 63) & 128 end
	end
	if (player.side == 0 and player.x >= 0x1860 and (heading < 64 or heading > 192)) or
		(player.side ~= 0 and player.x <= -0x1860 and heading > 64 and heading < 192) then heading = heading < 128 and 64 or 192 end
	return heading
end

-- 2F964 / 2EC14: the first defender selects a row, the second a column.
-- Until round three (or outside pressure range) use the opposite octant.
local start_carry<const> = function(match, player, tick)
	player.last_receiver = -1
	local receiver<const> = player.receiver
	local heading = (receiver and receiver.distance <= 0xe00 and player.role > 3) and (receiver.bearing + 16) & 0xe0 or (player.side == 0 and 0 or 128)
	local defenders<const> = match.ranks[1 - player.side]
	local opponent<const> = defenders[1]
	local reach<const> = 0x600 + 8 * (match.difficulty + player.conceded)
	if opponent and opponent.duel.current_id ~= 'victim' and opponent.distance <= reach then
		local sector<const> = (((opponent.bearing + 16) & 0xe0) - heading) & 255
		local column = 4
		if match.round >= 3 then
			local second<const> = defenders[2]
			if second and second.distance <= reach then
				column = ((second.bearing + 16 - heading) & 255) >> 5
			end
		end
		local steer = s16(evade[(sector >> 2) + column])
		-- 2EC80: BTST on the high byte of the existing random word.
		if steer < 0 then steer = (match.rng & 0x100) ~= 0 and 64 or 192 end
		heading = (heading + steer) & 255
	end
	player.target = attack_heading(player, (heading + 128) & 255)
	player.run_left = math.max(5, 19 - ((((tick & 7) + match.difficulty) // 2 + player.conceded + match.round) // 2))
	return '/carry'
end

return { decide = decide, start_carry = start_carry }
