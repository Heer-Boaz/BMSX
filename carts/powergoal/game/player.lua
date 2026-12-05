local data<const> = require('game/rom_data')
local ball<const> = require('game/ball')
local sound<const> = require('audio/match').request
local field<const> = require('game/field')
local geo<const> = require('game/geometry')
local signed16<const> = require('game/words').signed16

local input_angles<const>: *u16 = data.input_angles
local charge_counts<const>: *u16 = data.charge_counts
local follow_counts<const>: *u16 = data.follow_counts
local pc_counts<const>: *u16 = data.pass_charge_counts
local pf_counts<const>: *u16 = data.pass_follow_counts
local tackle_counts<const>: *u16 = data.tackle_counts
local recover_counts<const>: *u16 = data.recover_counts
local walk<const>: *u16 = data.walk_base
local idle<const>: *u16 = data.idle_base
local near_idle<const>: *u16 = data.near_idle_base
local charge<const>: *u16 = data.charge_base
local shot<const>: *u16 = data.shot_base
local pass_charge<const>: *u16 = data.pass_charge_base
local pass_pose<const>: *u16 = data.pass_base
local tackle_pose<const>: *u16 = data.tackle_base
local recover_pose<const>: *u16 = data.recover_base

-- 156ca family. Pose is a graphic id; the presenter does not run animation
-- counters, nor does the game's tick depend on whether this actor is visible.
local locomotion<const> = function(a)
	local dir<const> = ((a.facing+16) & 255) >> 5
	if a.speed == 0 then
		if a.ball_distance > 0x580 then a.graphic = idle[0]+dir
		else
			if a.idle_time == 0 then a.idle_time, a.idle_pose = 17, (a.idle_pose+1) % 3 end
			a.idle_time = a.idle_time - 1
			a.graphic = near_idle[0]+(a.idle_pose << 3)+dir
		end
	else
		local speed = signed16(a.speed)
		if speed < 10 then speed = 10 end
		a.walk = a.walk + (speed >> 3)
		if a.walk >= 0x50 then a.walk = 0 end
		a.graphic = walk[0]+(a.walk & 0x78)+dir
	end
end

-- 14d14 and ground shot correction. Facing/heading remain different while
-- turning; the correction targets the actual two corners, not the goal centre.
local shot_angle<const> = function(a, facing, rng)
	local x, angle = signed16(a.x), facing
	if a.side == 1 then angle = (128-angle) & 255 else x = -x end
	if angle < 0x50 or angle > 0xb0 then return facing end
	x = signed16(x-0x1c00)
	if x >= 0 or x < -0xa00 then return facing end
	local octant<const> = x // 256
	local target = geo.polar(x, 0xd0a-a.y)
	local jitter<const> = (rng >> 8) & 3
	if ((angle-target) & 255) <= ((octant+0x1b) & 255) then target = target-jitter
	else
		target = geo.polar(x, 0x12f6-a.y)
		if ((angle-target) & 255) < ((-octant-0x1b) & 255) then return facing end
		target = target+jitter
	end
	if a.side == 1 then target = 128-target end
	return target & 255
end

local kick<const> = function(m, a, kind, strength, aim)
	local b<const> = m.ball
	a.flags = a.flags | 0x2000
	a.wind, a.stage, a.speed, a.facing = 0, 0, 8, a.heading
	local diff<const> = (a.facing-aim) & 255
	local curve = 0
	if ((diff+0x60) & 255) <= 64 then curve = 1 elseif ((diff+0xe0) & 255) <= 64 then curve = -1 end
	if kind == 16 then
		m.impact = 0x11
		a.action, a.remaining, a.graphic = 0x159c4, follow_counts[0], shot[0]
		if (b.flags & 0x8000) ~= 0 and b.owner == a then
			local lift = 0x10
			if strength == 1 then lift = 0x20 elseif strength == 2 then lift = 0x2e end
			ball.shoot(b, a, shot_angle(a, a.facing, m.rng), 0x3c+strength*2, lift << 16, curve, m.rng)
			sound(m,0x69)
			if curve ~= 0 then sound(m,0x69) end
		end
	else
		a.action, a.remaining, a.graphic = 0x15780, pf_counts[0], pass_pose[0]
		if (b.flags & 0x8000) ~= 0 and b.owner == a then
			local dx<const>, dy<const> = geo.vector(a.facing, 64)
			b.x, b.y, b.z = (a.x+dx) & 0xffff, (a.y+dy) & 0xffff, 0
			local distance, speed = 0x400, 30
			if strength == 1 then distance, speed = 0x900, 35
			elseif strength == 2 then distance, speed = 0xe00, 38 end
			ball.pass(b, a, a.facing, distance, speed, m.rng, curve, false)
			sound(m,strength == 2 and 0x60 or (strength == 1 and 0x52 or 0x51))
		end
	end
	a.graphic = a.graphic + (((a.facing+16) & 255) >> 5)
	field.displace(a)
end

local tackle<const> = function(m, a)
	a.flags = a.flags | 0xa000
	a.action, a.stage, a.remaining, a.speed = 0x15b18, 0, tackle_counts[0], 16
	a.facing, a.contact = a.heading, false
	-- 15b18 saves the victim reaction at slide entry, not at impact.
	a.hit_kind = ((m.ball.owner.facing-a.facing+32) & 255) <= 64 and 2 or 6
	field.displace(a)
	a.graphic = tackle_pose[0]+(((a.facing+16) & 255) >> 5)
	sound(m,0x67)
end

-- 5250 / 15b18. Project the live polar relation into the tackler's forward
-- rectangle; the tackle pokes the ball free, it never glues it to the tackler.
local tackle_contact<const> = function(m, a)
	local b<const> = m.ball
	if a.contact or ((b.flags & 0x8000) ~= 0 and b.owner.side == a.side) then return end
	local f, w, h, z = 0x80, 0xa0, 0x90, 0xa0
	if (b.flags & 0x8000) ~= 0 then
		if (b.owner.flags & 0x8020) ~= 0 then return end
		f, w, h, z = 0x70, 0x80, 0x60, 0x80
	end
	local x<const>, y<const> = geo.vector(a.ball_angle-a.facing, a.ball_distance)
	if ((b.z-a.height) & 0xffff) > z or ((x-f+w) & 0xffff) > 2*w or ((y+h) & 0xffff) > 2*h then return end
	a.contact = true
	if (b.flags & 0x8000) ~= 0 then
		-- Direct owner window: 0xb8a interrupts the victim at their
		-- own slot, even if it is later in this very same game tick.
		local owner<const> = b.owner
		owner.flags, owner.pending, owner.attacker, owner.action = owner.flags | 0x2000, 1 << a.hit_kind, a, 0x168d6
	end
	local dx<const>, dy<const> = geo.vector(a.facing, 0x100)
	b.x, b.y, b.z = (a.x+dx) & 0xffff, (a.y+dy) & 0xffff, 0
	ball.claim(b,a)
	ball.pass(b, a, a.facing, 0x200, 20, m.rng, 0, false)
	m.impact = 0x11
	sound(m,0x89)
end

-- Actions resume on the next original tick (DBRA inclusive counters).
local action_tick<const> = function(m, a, keys, aim)
	local act<const> = a.action
	if act == 0x15b18 then tackle_contact(m, a) end
	if act == 0x159cc or act == 0x15788 then
		local bit<const> = act == 0x159cc and 16 or 32
		if not a.released then
			if (keys & bit) == 0 then a.released = true else a.wind = a.wind+1 end
		end
	end
	a.remaining = a.remaining-1
	if a.remaining < 0 then
		a.stage = a.stage+1
		if act == 0x159cc or act == 0x15788 then
			if a.stage == 4 then
				kick(m, a, act == 0x159cc and 16 or 32, a.wind > 10 and 2 or 1, aim)
				return
			end
			if act == 0x159cc then a.remaining = charge_counts[a.stage] else a.remaining = pc_counts[a.stage] end
		elseif act == 0x15b18 then
			if a.stage == 6 then a.action, a.stage, a.remaining = 0x15caa, 0, recover_counts[0]
			else a.remaining = tackle_counts[a.stage]; if a.stage == 2 then a.speed = 60 end end
		elseif act == 0x15caa then
			if a.stage == 2 then a.action = 0 else a.remaining = recover_counts[a.stage] end
		elseif act == 0x159c4 then
			if a.stage == 6 then a.action = 0 else a.remaining = follow_counts[a.stage] end
		elseif act == 0x15780 then
			if a.stage == 7 then a.action = 0 else a.remaining = pf_counts[a.stage] end
		end
	end
	if a.action == 0 then a.flags = a.flags & 0x1fff; a.speed, a.wind = 0, 0; locomotion(a); return end
	local base = shot[0]
	if a.action == 0x15b18 then
		base = tackle_pose[0]
		if a.stage >= 2 then a.speed = math.max(0, a.speed-3) end
	elseif a.action == 0x15caa then base = recover_pose[0]
	elseif a.action == 0x159cc then base = charge[0]
	elseif a.action == 0x15788 then base = pass_charge[0]
	elseif a.action == 0x15780 then base = pass_pose[0] end
	field.displace(a)
	a.graphic = base + (a.stage << 3) + (((a.facing+16) & 255) >> 5)
end

local control<const> = function(m, a, keys, pressed)
	local dir<const> = (~keys) & 15
	local aim = a.heading
	if dir ~= 15 then aim = input_angles[dir] end
	if a.action ~= 0 then action_tick(m, a, keys, aim); return end
	local b<const> = m.ball
	if (b.flags & 0x8000) ~= 0 and b.owner == a then
		if a.wind == 0 then
			a.heading = aim
			if (keys & 16) ~= 0 then a.kick_button = 16 elseif (keys & 32) ~= 0 then a.kick_button = 32 else a.kick_button = 0 end
		end
		if a.kick_button ~= 0 then
			a.wind = a.wind+1
			if a.wind > 5 then
				a.stage, a.speed, a.released = 0, 8, false
				if a.kick_button == 16 then a.action, a.remaining = 0x159cc, charge_counts[0]+1
				else a.action, a.remaining = 0x15788, pc_counts[0]+1 end
				action_tick(m, a, keys, aim); return
			elseif (keys & a.kick_button) == 0 then kick(m, a, a.kick_button, 0, aim); return end
		end
	else
		a.heading, a.wind = aim, 0
		if (pressed & 16) ~= 0 then tackle(m, a); return end
	end
	if dir == 15 then
		a.speed = a.speed-2; if a.speed <= a.minimum then a.speed = 0 end
	else
		local limit = a.run
		if (b.flags & 0x8000) ~= 0 and b.owner == a then limit = a.dribble end
		if a.speed < limit then a.speed = math.max(a.speed+2, a.minimum)
		elseif a.speed > limit then a.speed = a.speed-1 end
	end
	field.displace(a); field.turn(a,a.heading); locomotion(a)
end

return {control=control, kick=kick, tackle=tackle, locomotion=locomotion, action_tick=action_tick}
