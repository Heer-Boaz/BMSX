local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local divs<const> = require('game/words').divs

-- 24b28..24b82: only a later field slot can get the head start.
local choose_partner<const> = function(match)
	local scorer<const> = match.owner
	if scorer.captain or (match.tick+match.field_clock)&1==0 then return end
	for i=scorer.side*11+scorer.slot+2,scorer.side*11+10 do
		local mate<const> = match.players[i]
		if not mate.captain and not mate.sent_off then return mate end
	end
end

local partner<const> = {
	initial = 'approach',
	states = {
		approach = {
			entering_state = function(self)
				motion.travel(self, clips.partner_x * self.celebration.sign, clips.partner_y, 32)
				motion.advance(self, self.scene.members.match)
			end,
			update = function(self)
				local match<const> = self.scene.members.match
				if motion.advance(self, match) then return end
				if not match.restart.partner then return '/home' end
				return '/partner/ready'
			end,
		},
		ready = {
			entering_state = function(self)
				local group<const> = self.scene.members.match.restart
				group.partner_ready = true
				group.x, group.y = self.x, self.y
				self.graphic = self.x < 0 and kit.pair_left + 1 or kit.pair_right + 1
			end,
			update = function(self)
				if not self.scene.members.match.restart.active then return '/home' end
			end,
		},
	},
}

local run_up<const> = function(self)
	self.x = self.x + self.celebration.dx
	motion.stride(self, 28, kit.run, 80)
end

local duet<const> = {
	initial = 'start',
	states = {
		start = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				local sign<const> = self.celebration.sign
				match.restart.x, match.restart.y = 0xb00 * sign, 0x1980
				motion.travel(self, -0xa00 * sign, 0x1b60, 28)
				motion.advance(self, match)
			end,
			update = function(self)
				local match<const> = self.scene.members.match
				if motion.advance(self, match) then return end
				local part<const> = self.celebration
				part.dx = self.route.vx // 65536
				if match.restart.routine.duet == 'jump' then
					part.laps = clips.jumping_laps
					part.prop = part.dx < 0 and kit.jump_prop_left or kit.jump_prop_right
					self.prop_mirror = false
					return '/duet/run_up'
				end
				part.prop = kit.wave_prop
				self.prop_mirror = part.dx < 0
				return '/duet/wave'
			end,
		},
		wave = {
			timelines = {
				reaction = {
					def = clips.wave, on_finished = '/duet/meet',
				},
			},
			update = function(self) self.timelines:advance('reaction') end,
			exiting_state = function(self) self.prop = nil end,
		},
		-- The launch pose is determined by distance, not elapsed ticks.
		run_up = {
			entering_state = run_up,
			update = function(self)
				if self.scene_step == 8 then return '/duet/jump' end
				run_up(self)
			end,
		},
		jump = {
			exiting_state = function(self) self.prop = nil end,
			timelines = {
				reaction = {
					def = clips.jump,
					on_finished = function(self)
						self.scene_frac, self.scene_step = 0, 16
						self.celebration.laps = self.celebration.laps - 1
						if self.celebration.laps > 0 then return '/duet/run_up' end
						return '/duet/cross'
					end,
				},
			},
			update = function(self) self.timelines:advance('reaction') end,
		},
		cross = {
			entering_state = function(self)
				motion.travel(self, 0xa00 * self.celebration.sign, 0x1b60, 28)
				motion.advance(self, self.scene.members.match)
			end,
			update = function(self)
				if not motion.advance(self, self.scene.members.match) then return '/duet/meet' end
			end,
		},
		meet = {
			entering_state = function(self)
				local match<const>, part<const> = self.scene.members.match, self.celebration
				local group<const> = match.restart
				if not group.partner_ready then
					group.partner = nil
					return '/release'
				end
				group.partner_ready, group.encore = false, true
				part.land_x, part.land_y = group.partner.x, group.partner.y
				motion.travel(self, part.land_x + (self.x < 0 and 0x1e0 or -0x1e0), part.land_y + 0x1a0, 28, 0x30a)
				motion.advance(self, match)
			end,
			update = function(self)
				if not motion.advance(self, self.scene.members.match) then return '/duet/leap' end
			end,
		},
		leap = {
			entering_state = function(self)
				local part<const> = self.celebration
				local left<const> = self.x < 0
				part.base = left and kit.pair_left or kit.pair_right
				part.launch_x, part.launch_y = (self.x + (left and -128 or 128)) << 16, (self.y - 128) << 16
				part.vx = divs((part.land_x << 16) - part.launch_x, clips.leap_turns)
				part.vy = divs((part.land_y << 16) - part.launch_y, clips.leap_turns)
			end,
			timelines = { reaction = { def = clips.leap, on_finished = '/duet/pair' } },
			update = function(self) self.timelines:advance('reaction') end,
		},
		pair = {
			entering_state = function(self)
				-- 24D3E: the shared pose replaces the partner's standing sprite.
				local partner<const> = self.scene.members.match.restart.partner
				partner.held_by = self
				partner.scene_step, partner.scene_frac = 0, 0
				self.scene_step, self.scene_frac = 0, 0
				self.x, self.y, self.z, self.draw_z = self.celebration.land_x, self.celebration.land_y, 0, 0
				self.layer2, self.layer3 = 0, 0
			end,
			timelines = { reaction = { def = clips.pair, on_finished = '/release' } },
			update = function(self) self.timelines:advance('reaction') end,
			exiting_state = function(self)
				self.facing = 192
				local partner<const> = self.scene.members.match.restart.partner
				partner.held_by = nil
				partner.facing = self.celebration.land_x < 0 and 160 or 96
			end,
		},
	},
}

local register_states<const> = function(states)
	states.partner = partner
	states.duet = duet
end

return { choose_partner = choose_partner, register_states = register_states }
