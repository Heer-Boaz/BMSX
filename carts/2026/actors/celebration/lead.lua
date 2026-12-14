local camera<const> = require('video/goal_camera')
local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local routines<const> = require('rules/celebration')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local lineup_x<const>: *u16 = clips.lineup_x
local quartet<const>: *u16 = clips.quartet_xy

-- 24f2a: claim marks in field-slot order. Each player's delay counts
-- only after the last participant has reached the row and turned.
local lineup<const> = {
	initial = 'assemble',
	states = {
		assemble = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				local group<const> = match.restart
				local x<const> = s16(lineup_x[group.row]) * self.celebration.sign
				group.row, group.barrier = group.row + 1, group.barrier + 1
				motion.travel(self, x, clips.lineup_y, 28)
				motion.advance(self, match)
			end,
			update = function(self)
				if not motion.advance(self, self.scene.members.match) then return '/lineup/turn' end
			end,
		},
		turn = {
			entering_state = function(self) self:stand(((self.facing + 16) & 255) >> 5) end,
			update = function(self)
				motion.turn(self, 192)
				if self.facing == 192 then return '/lineup/ready' end
				self:stand(((self.facing + 16) & 255) >> 5)
			end,
		},
		ready = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				match.restart.barrier = match.restart.barrier - 1
				self.x, self.y = self.route.x, clips.lineup_y
				self:stand(6)
				self.celebration.hold = clips.lineup_hold + (self.x == 0 and 0 or rng(match) & 7)
			end,
			update = function(self)
				if self.scene.members.match.restart.barrier ~= 0 then return end
				self.celebration.hold = self.celebration.hold - 1
				if self.celebration.hold == 0 then return '/lineup/pose' end
			end,
		},
		pose = {
			entering_state = function(self)
				self.layer2, self.layer3 = 0, 0
				self.celebration.base = kit.lineup
			end,
			timelines = {
				celebration = {
					play_options = clips.lineup,
					on_finished = function(self)
						if self.x == 0 then return '/release' end
						return '/home'
					end,
				},
			},
			update = function(self) self.timelines:advance('celebration') end,
		},
	},
}

local quartet_arrival<const> = function(self)
	if not motion.advance(self, self.scene.members.match) then return '/quartet/ready' end
end

local group_pose<const> = {
	initial = 'leader',
	states = {
		leader = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				match.restart.x, match.restart.y = 0x100 * self.celebration.sign, 0x1a00
				motion.travel(self, match.restart.x, 0x1b60, 28)
				motion.advance(self, match)
			end,
			update = quartet_arrival,
		},
		member = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				local index<const> = 2 * (3 - self.role // 3)
				match.restart.barrier = match.restart.barrier - 1
				motion.travel(self, quartet[index] * self.celebration.sign, quartet[index + 1], 25)
				motion.advance(self, match)
			end,
			update = quartet_arrival,
		},
		ready = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				match.restart.barrier = match.restart.barrier + 1
				local lead<const> = self == match.owner
				local left<const> = (lead and self.x < 0) or (not lead and self.x > 0x100 * self.celebration.sign)
				self.celebration.base = left and kit.quartet_left or kit.quartet_right
				self.graphic = self.celebration.base
			end,
			update = function(self)
				local match<const> = self.scene.members.match
				if match.restart.barrier ~= 0 then return end
				if self == match.owner then return '/quartet/lead_pose' end
				return '/quartet/pose'
			end,
		},
		lead_pose = {
			timelines = { celebration = { play_options = clips.quartet_lead, on_finished = '/quartet/exit' } },
			update = function(self) self.timelines:advance('celebration') end,
		},
		pose = {
			timelines = { celebration = { play_options = clips.quartet, on_finished = '/home' } },
			update = function(self) self.timelines:advance('celebration') end,
		},
		exit = {
			entering_state = function(self)
				motion.travel(self, 0xa00 * self.celebration.sign, 0x1b60, 28)
				motion.advance(self, self.scene.members.match)
			end,
			update = function(self)
				if not motion.advance(self, self.scene.members.match) then return '/release' end
			end,
		},
	},
}

local register_states<const> = function(states)
	states.lineup = lineup
	states.quartet = group_pose
	states.lead = {
		entering_state = function(self)
			local match<const> = self.scene.members.match
			local kind<const> = match.score.kind
			camera.follow_scorer(match, self)
			if kind == routines.lineup then
				match.restart.encore = true
				return '/lineup'
			end
			if kind == routines.late_lead then return '/late_lead' end
			if kind == routines.slide or kind == routines.solo then return '/run_to_mark' end
			-- 24b28..24b82: a chosen partner gets one turn's head start.
			if not match.restart.partner then return '/sideline' end
		end,
		update = function() return '/sideline' end,
	}
	states.late_lead = {
		entering_state = function(self)
			self.scene.members.match.restart.encore = true
			local left<const> = ((self.facing + 64) & 255) >= 128
			self.facing = left and 160 or 224
			self.celebration.base = left and kit.late_left or kit.late_right
		end,
		timelines = { celebration = { play_options = clips.late_lead, on_finished = '/release' } },
		update = function(self) self.timelines:advance('celebration') end,
	}
	states.run_to_mark = {
		entering_state = function(self)
			local match<const> = self.scene.members.match
			local group<const> = match.restart
			if match.score.kind == routines.slide then group.x, group.y = -512 * self.celebration.sign, 0x1400
			else group.x, group.y = 0, 0x1600 end
			motion.travel(self, group.x, group.y, 28)
			motion.advance(self, match)
		end,
		update = function(self)
			local match<const> = self.scene.members.match
			if motion.advance(self, match) then return end
			if match.score.kind == routines.slide then return '/slide' end
			return '/solo'
		end,
	}
	states.slide = {
		entering_state = function(self)
			local left<const> = self.route.vx < 0
			self.celebration.base = left and kit.slide_left or kit.slide_right
			self.facing = left and 64 or 32
			self.route.vy = clips.slide_lift
		end,
		timelines = { celebration = { play_options = clips.slide, on_finished = '/release' } },
		update = function(self) self.timelines:advance('celebration') end,
		exiting_state = function(self) self.scene.members.match.restart.raised = false end,
	}
	states.solo = {
		entering_state = function(self)
			self.celebration.base = self.route.vx < 0 and kit.solo_left or kit.solo_right
		end,
		timelines = { celebration = { play_options = clips.solo, on_finished = '/release' } },
		update = function(self) self.timelines:advance('celebration') end,
	}
	states.sideline = {
		entering_state = function(self)
			local match<const> = self.scene.members.match
			local group<const> = match.restart
			group.x, group.y = -0xc00 * self.celebration.sign, 0x1a80
			motion.travel(self, group.x, group.y, 28)
			motion.advance(self, match)
		end,
		update = function(self)
			if not motion.advance(self, self.scene.members.match) then return '/rail' end
		end,
	}
	states.rail = {
		entering_state = function(self)
			motion.travel(self, -0xb00 * self.celebration.sign, 0x1b60, 28)
			motion.advance(self, self.scene.members.match)
		end,
		update = function(self)
			local match<const> = self.scene.members.match
			if motion.advance(self, match) then return end
			match.restart.raised = true
			if match.score.kind == routines.quartet then return '/quartet' end
			return '/duet'
		end,
	}
end

return { register_states = register_states }
