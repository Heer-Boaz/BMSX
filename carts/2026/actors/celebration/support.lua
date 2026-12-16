local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local jitter<const>: *u16 = clips.pace_variation
local cosine<const>: *u16 = geo.cosine

-- Sample a new heading only at a bend. The first stride belongs to
-- the turn that picked the destination, including on state entry.
local pursue<const> = function(player, x, y, control, speed)
	motion.chase(player, geo.polar(x - player.x, y - player.y), control, speed, false)
	motion.advance(player, player.scene.members.match)
end

-- 252d4 / 25336: the tangent uses the player's mark, the radius follows the group.
local orbit_step<const> = function(player)
	local match<const>, part<const> = player.scene.members.match, player.celebration
	local group<const> = match.restart
	local inward<const> = geo.polar(part.x - player.x, part.y - player.y)
	local heading<const> = inward + part.turn
	local x<const> = group.x + s16(cosine[heading & 255]) * part.radius // 65536
	local y<const> = group.y + s16(cosine[(heading + 192) & 255]) * part.radius // 65536
	motion.chase(player, geo.polar(x - player.x, y - player.y), part.control, part.speed, true, part.face_mark and inward)
	motion.advance(player, match)
end

-- 25426: each group of runs has one destination but a new pace per bend.
local wander<const> = function(player)
	local match<const>, part<const> = player.scene.members.match, player.celebration
	if not match.restart.active then return '/home' end
	if part.runs == 0 then
		part.runs = (rng(match) & 15) + 9
		local roll<const> = rng(match)
		part.x, part.y = s16(roll) // 128, player.y + (((roll & 255) ~ 128) - 128)
	end
	part.runs = part.runs - 1
	pursue(player, part.x, part.y, 0x50c, 30 + s16(jitter[rng(match) & 15]))
end

local register_states<const> = function(states)
	states.wander = {
		entering_state = function(self)
			self.celebration.runs = 0
			return wander(self)
		end,
		update = function(self)
			if not motion.advance(self, self.scene.members.match) then return wander(self) end
		end,
	}
	states.drift = {
		entering_state = function(self)
			local part<const> = self.celebration
			local roll<const> = rng(self.scene.members.match)
			part.x = self.x + (self.x < 0 and roll & 255 or -(roll & 255))
			part.y = self.y - (roll >> 8)
			pursue(self, part.x, part.y, 0x306, 30 + s16(jitter[rng(self.scene.members.match) & 15]))
		end,
		update = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			if motion.advance(self, match) then return end
			if not match.restart.active then return '/home' end
			pursue(self, part.x, part.y, 0x306, 30 + s16(jitter[rng(match) & 15]))
		end,
	}
	states.close_in = {
		entering_state = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			local group<const> = match.restart
			local roll<const> = rng(match)
			part.dx, part.dy = ((roll & 255) ~ 128) - 128, ((roll >> 8) ~ 128) - 128
			part.closing = false
			pursue(self, group.x + part.dx * 2, group.y + part.dy, 0x306, 25 + s16(jitter[rng(match) & 15]))
		end,
		update = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			if motion.advance(self, match) then return end
			local group<const> = match.restart
			if part.closing and (not group.raised or math.abs(group.x - self.x) + math.abs(group.y - self.y) < 0x300) then
				return '/orbit'
			end
			part.closing = group.raised
			pursue(self, group.x + part.dx * 2, group.y + part.dy, 0x306, 25 + s16(jitter[rng(match) & 15]))
		end,
	}
	states.follow = {
		entering_state = function(self)
			local group<const>, part<const> = self.scene.members.match.restart, self.celebration
			local roll<const> = rng(self.scene.members.match)
			part.dx = ((roll & 255) ~ 128) - 128
			part.dy = (((roll >> 7) & 511) ~ 256) - 256 - 0x180
			part.speed = 31 + s16(jitter[rng(self.scene.members.match) & 15])
			pursue(self, group.x + part.dx, group.y + part.dy, 0x307, part.speed)
		end,
		update = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			if motion.advance(self, match) then return end
			local group<const> = match.restart
			if not group.active then return '/home' end
			if group.partner_ready then return '/circle' end
			pursue(self, group.x + part.dx, group.y + part.dy, 0x307, part.speed)
		end,
	}
	states.circle = {
		entering_state = function(self)
			local part<const> = self.celebration
			local roll<const> = rng(self.scene.members.match)
			part.dx = (((roll & 255) ~ 128) - 128) * 2
			part.dy = (((roll >> 7) & 511) ~ 256) - 256
			return '/orbit'
		end,
	}
	states.orbit = {
		entering_state = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			local orbit<const> = match.restart.routine.orbit
			-- 252D4 restarts the slide's five-step strip but keeps the
			-- fractional stride. 25336 keeps the normal running animation.
			part.face_mark = orbit.face_mark
			if part.face_mark then self.scene_step = 0 end
			part.radius = 0xd80 + (rng(match) & 511)
			part.x, part.y = match.restart.x + part.dx, match.restart.y + part.dy
			part.speed = orbit.speed + (rng(match) & 7)
			part.control = orbit.control
			part.turn = self.side == orbit.clockwise_side and -64 or 64
			orbit_step(self)
		end,
		update = function(self)
			local match<const> = self.scene.members.match
			if motion.advance(self, match) then return end
			if not match.restart.active then return '/home' end
			orbit_step(self)
		end,
		exiting_state = function(self) self.air_y = nil end,
	}
end

return { register_states = register_states }
