local weight<const> = require('rules/highlights')
local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local scan<const> = require('game/relations').scan
local clips<const> = require('content/kick_poses')
local pose<const> = require('actors/footballer/pose')

-- a2f0: choose the whole move from the incoming direction, not a pose.
local choose<const> = function(aim, incoming, tick)
	local delta<const> = (incoming - aim + 16) & 0xe0
	if delta == 0 then
		return ((aim & 0x60) == 0x40 or tick & 1 == 0) and '/aerial/header' or '/aerial/falling_volley'
	elseif delta == 32 or delta == 224 then
		return tick & 1 == 0 and '/aerial/short_volley' or '/aerial/long_volley'
	elseif delta == 128 then
		if aim & 0x60 == 0x40 or tick & 255 >= 0xaa then return '/aerial/overhead' end
		return tick & 255 < 0x55 and '/aerial/heel_volley' or '/aerial/scissors'
	end
	return tick & 1 == 0 and '/aerial/turning_volley' or '/aerial/twisting_volley'
end

local redirect<const> = function(match, striker, field_clock, incoming)
	striker.held_ticks = striker.held_ticks | 0x8000
	striker.state_machines:dispatch('first_touch', choose(striker.target, incoming, field_clock))
	match.highlight = weight.shot
end

local begin<const> = function(match, striker, field_clock, incoming, high)
	if high then
		-- 9ed6: scan the proposed step without committing the position.
		local x<const>, y<const> = striker:step_for_ai()
		striker.held_ticks = (striker.held_ticks + 1) & 65535
		scan(match, striker, x, y)
		return redirect(match, striker, field_clock, incoming)
	end
	striker.state_machines:dispatch('first_touch', '/aerial/short_volley')
	match.highlight=weight.shot
end

local lock_ball<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	ball.flags = ball.flags | 0x800
end

-- CEAE snaps the four sectors nearest vertical before the first pose.
local align_boot<const> = function(self)
	lock_ball(self)
	local aim<const> = self.target
	if aim > 32 and aim <= 64 then self.target = 32
	elseif aim > 64 and aim < 96 then self.target = 96
	elseif aim > 160 and aim < 192 then self.target = 160
	elseif aim >= 192 and aim < 224 then self.target = 224 end
	self.facing = self.target
end

-- AE62/AEBA save the corrected heading before the windup. ADDE and
-- AF36 do the same work at contact, after the player has turned.
local line_up<const> = function(self)
	if stands.boot_lock then self:emit('crowd_boot_lock') end
	local match<const> = self.scene.members.match
	self.target = kick.aim(self, match.field_clock + match.tick)
	self.facing = self.target
end

local release<const> = function(self, height, speed, lift)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	ball.z = (height << 16) | (ball.z & 65535)
	kick.launch(match, self, self.target, speed, lift)
end

-- CB8C/CC22: the landing belongs to the end of the arc, not to
-- an interruption or to the end of the recovery animation.
local land<const> = function(self)
	pose.clear(self)
	sound.play(cues.body_lands)
end

local takeoff<const> = function(self)
	self.air_dx, self.air_dy = geo.vector(self.target, self.dribble + self.boost)
end

local heel_west<const>, heel_east<const> = { params = 0 }, { params = 6 }
local scissors_west<const>, scissors_east<const> = { params = -16 }, { params = 16 }
local heel_direction<const> = function(self)
	return self.facing > 64 and self.facing < 192 and heel_west or heel_east
end
local scissors_direction<const> = function(self)
	return self.facing > 64 and self.facing < 192 and scissors_west or scissors_east
end

local state<const> = {
	initial = '/aerial/short_volley',
	update = function(self) self.timelines:advance('kick_pose') end,
	exiting_state = function(self)
		self:remove_tag('playing_ball')
		pose.clear(self)
	end,
	states = {
		short_volley = {
			entering_state = line_up,
			timelines = { kick_pose = { def = clips.short_windup, on_finished = '/aerial/short_follow' } },
		},
		short_follow = {
			entering_state = function(self) release(self, 0, 54, 0x2a0000) end,
			timelines = { kick_pose = { def = clips.short_follow, on_finished = '/ready' } },
		},
		long_volley = {
			entering_state = line_up,
			timelines = { kick_pose = { def = clips.long_windup, on_finished = '/aerial/long_follow' } },
		},
		long_follow = {
			entering_state = function(self) release(self, 0, 54, 0x2a0000) end,
			timelines = { kick_pose = { def = clips.long_follow, on_finished = '/ready' } },
		},
		header = {
			entering_state = function(self)
				self.facing = self.target
				if stands.boot_lock then self:emit('crowd_boot_lock') end
				lock_ball(self)
				takeoff(self)
			end,
			timelines = { kick_pose = { def = clips.header, on_finished = function()
				sound.play(cues.body_lands)
				return '/ready'
			end } },
		},
		falling_volley = {
			entering_state = function(self)
				self.facing = self.target
				lock_ball(self)
				local ball<const> = self.scene.members.match.ball
				ball.vx, ball.vy = 0, 0
			end,
			timelines = { kick_pose = { def = clips.falling_windup, on_finished = '/aerial/falling_follow' } },
		},
		falling_follow = {
			entering_state = function(self)
				line_up(self)
				release(self, 0xc0, 63, 0x1e0000)
			end,
			timelines = { kick_pose = { def = clips.falling_follow, on_finished = '/aerial/fall' } },
			exiting_state = pose.clear,
		},
		fall = {
			entering_state = takeoff,
			timelines = { kick_pose = { def = clips.falling, on_finished = '/aerial/get_up' } },
		},
		get_up = {
			entering_state = land,
			timelines = { kick_pose = { def = clips.get_up, on_finished = '/ready' } },
		},
		overhead = {
			entering_state = lock_ball,
			timelines = { kick_pose = { def = clips.overhead_windup, on_finished = '/aerial/bicycle' } },
			exiting_state = pose.clear,
		},
		bicycle = {
			entering_state = function(self) self.air_dx, self.air_dy = geo.vector(self.target, 24) end,
			timelines = { kick_pose = { def = clips.overhead, on_finished = '/aerial/overhead_recovery' } },
		},
		overhead_recovery = {
			entering_state = land,
			timelines = { kick_pose = { def = clips.overhead_recovery, on_finished = '/ready' } },
		},
		turning_volley = {
			entering_state = function(self)
				self.facing = self.target
				lock_ball(self)
			end,
			timelines = { kick_pose = { def = clips.turning_windup, on_finished = '/aerial/turn' } },
			exiting_state = pose.clear,
		},
		turn = {
			entering_state = function(self)
				takeoff(self) -- B126 saves the travel direction before CF10.
				local match<const> = self.scene.members.match
				self.target = kick.aim(self, match.field_clock + match.tick)
				self.facing = self.target
				release(self, 0xc0, 63, 0x1e0000)
				if stands.boot_lock then self:emit('crowd_boot_lock') end
			end,
			timelines = { kick_pose = { def = clips.turning, on_finished = '/aerial/get_up' } },
		},
		twisting_volley = {
			entering_state = function(self)
				local half = (self.facing + self.target) >> 1
				if ((self.target - half + 64) & 255) >= 128 then half = half + 128 end
				self.facing = half & 255
			end,
			timelines = { kick_pose = { def = clips.twisting_windup, on_finished = '/aerial/twist' } },
			exiting_state = pose.clear,
		},
		twist = {
			entering_state = function(self)
				lock_ball(self)
				takeoff(self)
			end,
			timelines = { kick_pose = { def = clips.twisting, on_finished = '/aerial/get_up' } },
		},
		heel_volley = {
			entering_state = align_boot,
			timelines = { kick_pose = {
				def = clips.heel_windup, play_options = heel_direction,
				on_finished = '/aerial/heel_follow',
			} },
		},
		heel_follow = {
			entering_state = function(self)
				line_up(self)
				release(self, 0x80, 63, 0x200000)
			end,
			timelines = { kick_pose = {
				def = clips.heel_follow, play_options = heel_direction,
				on_finished = '/aerial/knee_recovery',
			} },
		},
		knee_recovery = {
			timelines = { kick_pose = { def = clips.knee_recovery, on_finished = '/ready' } },
		},
		scissors = {
			entering_state = align_boot,
			timelines = { kick_pose = {
				def = clips.scissors_windup, play_options = scissors_direction,
				on_finished = '/aerial/scissors_follow',
			} },
		},
		scissors_follow = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				self.target = kick.aim(self, match.field_clock + match.tick)
				self.facing = self.target
				kick.launch(match, self, self.target, 63, 0x1e0000)
				if stands.boot_lock then self:emit('crowd_boot_lock') end
			end,
			timelines = { kick_pose = {
				def = clips.scissors_follow, play_options = scissors_direction,
				on_finished = '/ready',
			} },
		},
	},
}

return { redirect = redirect, begin = begin, state = state }
