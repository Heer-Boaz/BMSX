local motion<const> = require('game/celebration_motion')
local routines<const> = require('rules/celebration')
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
	local heading<const> = geo.polar(part.x - player.x, part.y - player.y) + part.turn
	local x<const> = group.x + s16(cosine[heading & 255]) * part.radius // 65536
	local y<const> = group.y + s16(cosine[(heading + 192) & 255]) * part.radius // 65536
	motion.chase(player, geo.polar(x - player.x, y - player.y), part.control, part.speed, true)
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
	states.support = {
		entering_state = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			local kind<const> = match.score.kind
			local roll<const> = rng(match)
			local dx<const> = ((roll & 255) ~ 128) - 128
			if kind == routines.late_lead then
				part.x = self.x + (self.x < 0 and roll & 255 or -(roll & 255))
				part.y = self.y - (roll >> 8)
				return '/drift'
			elseif kind == routines.slide then
				part.dx, part.dy = dx, ((roll >> 8) ~ 128) - 128
				return '/close_in'
			elseif kind == routines.solo then
				part.dx, part.dy = dx * 2, (((roll >> 7) & 511) ~ 256) - 256
				return '/orbit'
			end
			part.dx, part.dy = dx, (((roll >> 7) & 511) ~ 256) - 256 - 0x180
			part.speed = 31 + s16(jitter[rng(match) & 15])
			return '/follow'
		end,
	}
	states.drift = {
		entering_state = function(self)
			local part<const> = self.celebration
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
			pursue(self, group.x + part.dx, group.y + part.dy, 0x307, part.speed)
		end,
		update = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			if motion.advance(self, match) then return end
			local group<const> = match.restart
			if not group.active then return '/home' end
			if group.partner_ready then
				local roll<const> = rng(match)
				part.dx, part.dy = (((roll & 255) ~ 128) - 128) * 2, (((roll >> 7) & 511) ~ 256) - 256
				return '/orbit'
			end
			pursue(self, group.x + part.dx, group.y + part.dy, 0x307, part.speed)
		end,
	}
	states.orbit = {
		entering_state = function(self)
			local match<const>, part<const> = self.scene.members.match, self.celebration
			local slide<const> = match.score.kind == routines.slide
			part.radius = 0xd80 + (rng(match) & 511)
			part.x, part.y = match.restart.x + part.dx, match.restart.y + part.dy
			part.speed = (slide and 20 or 26) + (rng(match) & 7)
			part.control = slide and 0x308 or 2
			part.turn = self.side == (slide and 0 or 1) and -64 or 64
			orbit_step(self)
		end,
		update = function(self)
			local match<const> = self.scene.members.match
			if motion.advance(self, match) then return end
			if not match.restart.active then return '/home' end
			orbit_step(self)
		end,
	}
end

return { register_states = register_states }
