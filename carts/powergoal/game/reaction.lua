local data<const> = require('game/rom_data')
local ball<const> = require('game/ball')
local signed16<const> = require('game/words').signed16
local heavy_counts<const>: *u16 = data.fall_counts
local hit_counts<const>: *u16 = data.hit_counts
local forward_counts<const>: *u16 = data.forward_hit_counts
local hit_poses<const>: *u16 = data.hit_poses
local rise_counts<const>: *u16 = data.rise_counts

-- Dispatcher 168d6 has selected a reaction. The actor owns its live height,
-- animation cursor and actual resume PC. Return the original draw call and
-- its pose arguments: the match and the M19 camera use different views.
local advance<const> = function(a,b,match_state)
	local pc, sound = a.action, 0
	if pc == 0x16cfe or pc == 0x16b66 or pc == 0x16ab2 then
		local backwards<const> = pc == 0x16b66
		a.flags = a.flags | 0x8000
		a.speed = backwards and 2 or 16
		if backwards then a.heading = (a.facing & 0xff00) | ((a.facing+128) & 255)
		elseif pc == 0x16ab2 then a.heading = a.facing end
		ball.release(b,a)
		a.height, a.impulse, a.phase = 1, pc == 0x16cfe and 40 or 32, 0
		a.remaining = backwards and hit_counts[0] or (pc == 0x16ab2 and forward_counts[0] or heavy_counts[0])
		pc = backwards and 0x16b9c or (pc == 0x16ab2 and 0x16adc or 0x16d24)
	elseif pc == 0x16d7e or pc == 0x16bee or pc == 0x16b34 then
		local backwards<const> = pc == 0x16bee
		pc = backwards and 0x16b9c or (pc == 0x16b34 and 0x16adc or 0x16d24)
		a.remaining = (a.remaining-1) & 0xffff
		if a.remaining == 0xffff then
			a.phase = (a.phase+1) & 0xffff
			a.remaining = backwards and hit_counts[a.phase] or (pc == 0x16adc and forward_counts[a.phase] or heavy_counts[a.phase])
			if (a.remaining & 0x8000) ~= 0 then
				if backwards then a.heading = a.facing end
				pc = 0x16c16
			end
		end
	elseif pc == 0x16c42 then
		a.remaining = (a.remaining-1) & 0xffff
		if a.remaining ~= 0xffff then pc = 0x16c2e else
			a.heading, a.rise_pose, a.remaining = a.facing, 0, rise_counts[0]
			pc = 0x17328
		end
	elseif pc == 0x1734e then
		a.remaining = (a.remaining-1) & 0xffff
		if a.remaining == 0xffff then
			a.rise_pose = (a.rise_pose+8) & 0xffff
			a.remaining = rise_counts[a.rise_pose >> 3]
			if (a.remaining & 0x8000) ~= 0 then
				a.speed, a.pending, a.flags, a.action = 0, 0, a.flags & 0x3fff, 0x14ba8
				return 0
			end
		end
		pc = 0x17328
	end
	if pc == 0x16b9c or pc == 0x16d24 or pc == 0x16adc then
		if a.phase ~= 0 and a.height ~= 0 then
			a.height = (a.height+a.impulse) & 0xffff
			if (a.height & 0x8000) ~= 0 then a.height, sound = 0, 0x6d
			else a.impulse = (a.impulse-4) & 0xffff end
		end
		if pc == 0x16adc then
			a.speed, a.action = 16, 0x16b34
			return 0x179c4, data.forward_hit_base, hit_poses[a.phase] << 3, sound
		elseif pc == 0x16b9c then
			a.action = 0x16bee
			return 0x179c4, data.hit_base, hit_poses[a.phase] << 3, sound
		end
		a.action = 0x16d7e
		local pose = a.phase
		local heading<const> = signed16(a.heading)
		if heading <= 0x40 or heading >= 0xc0 then pose = (pose+6) & 0xffff end
		return 0x1717c, data.fall_base, pose, sound
	elseif pc == 0x17328 then
		a.action = 0x1734e
		return 0x17368, data.rise_base, a.rise_pose, 0
	end
	if pc == 0x16c16 then
		a.speed, a.remaining = 0, match_state == 3 and 120 or a.recovery_delay
	end
	a.action = 0x16c42
	return 0x17a3a, data.lying_base, 0, 0
end

return {advance=advance}
