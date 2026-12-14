local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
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

local begin<const> = function(match, striker, field_clock, incoming, high)
	local aim<const> = striker.target
	local move = '/aerial/short_volley'
	if high then
		-- 9ed6: scan the proposed step without committing the position.
		local x<const>, y<const> = striker:step_for_ai()
		scan(match, striker, x, y)
		striker.held_ticks = 0x8001
		move = choose(aim, incoming, field_clock)
	end
	striker.state_machines:dispatch('first_touch', move)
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

local release<const> = function(self, height, speed, lift)
	local match<const> = self.scene.members.match
	if match.owner ~= self then return end
	local ball<const> = match.ball
	ball.z = (height << 16) | (ball.z & 65535)
	kick.launch(match, self, self.target, speed, lift)
end

local takeoff<const> = function(self)
	self.air_dx, self.air_dy = geo.vector(self.target, self.dribble + self.boost)
end

local state<const> = {
	initial = '/aerial/short_volley',
	update = function(self) self.timelines:advance('kick_pose') end,
	exiting_state = pose.clear,
	states = {
		short_volley = {
			timelines = { kick_pose = { play_options = clips.short_windup, on_finished = '/aerial/short_follow' } },
		},
		short_follow = {
			entering_state = function(self) release(self, 0, 54, 0x2a0000) end,
			timelines = { kick_pose = { play_options = clips.short_follow, on_finished = '/ready' } },
		},
		long_volley = {
			timelines = { kick_pose = { play_options = clips.long_windup, on_finished = '/aerial/long_follow' } },
		},
		long_follow = {
			entering_state = function(self) release(self, 0, 54, 0x2a0000) end,
			timelines = { kick_pose = { play_options = clips.long_follow, on_finished = '/ready' } },
		},
		header = {
			entering_state = function(self)
				lock_ball(self)
				takeoff(self)
			end,
			timelines = { kick_pose = { play_options = clips.header, on_finished = '/ready' } },
		},
		falling_volley = {
			entering_state = function(self)
				lock_ball(self)
				local ball<const> = self.scene.members.match.ball
				ball.vx, ball.vy = 0, 0
			end,
			timelines = { kick_pose = { play_options = clips.falling_windup, on_finished = '/aerial/falling_follow' } },
		},
		falling_follow = {
			entering_state = function(self) release(self, 0xc0, 63, 0x1e0000) end,
			timelines = { kick_pose = { play_options = clips.falling_follow, on_finished = '/aerial/fall' } },
			exiting_state = pose.clear,
		},
		fall = {
			entering_state = takeoff,
			timelines = { kick_pose = { play_options = clips.falling, on_finished = '/aerial/get_up' } },
		},
		get_up = {
			entering_state = pose.clear,
			timelines = { kick_pose = { play_options = clips.get_up, on_finished = '/ready' } },
		},
		overhead = {
			entering_state = lock_ball,
			timelines = { kick_pose = { play_options = clips.overhead_windup, on_finished = '/aerial/bicycle' } },
			exiting_state = pose.clear,
		},
		bicycle = {
			entering_state = function(self) self.air_dx, self.air_dy = geo.vector(self.target, 24) end,
			timelines = { kick_pose = { play_options = clips.overhead, on_finished = '/aerial/overhead_recovery' } },
		},
		overhead_recovery = {
			entering_state = pose.clear,
			timelines = { kick_pose = { play_options = clips.overhead_recovery, on_finished = '/ready' } },
		},
		turning_volley = {
			entering_state = lock_ball,
			timelines = { kick_pose = { play_options = clips.turning_windup, on_finished = '/aerial/turn' } },
			exiting_state = pose.clear,
		},
		turn = {
			entering_state = function(self)
				release(self, 0xc0, 63, 0x1e0000)
				takeoff(self)
			end,
			timelines = { kick_pose = { play_options = clips.turning, on_finished = '/aerial/get_up' } },
		},
		twisting_volley = {
			entering_state = function(self)
				local half = (self.facing + self.target) >> 1
				if ((self.target - half + 64) & 255) >= 128 then half = half + 128 end
				self.facing = half & 255
			end,
			timelines = { kick_pose = { play_options = clips.twisting_windup, on_finished = '/aerial/twist' } },
			exiting_state = pose.clear,
		},
		twist = {
			entering_state = function(self)
				lock_ball(self)
				takeoff(self)
			end,
			timelines = { kick_pose = { play_options = clips.twisting, on_finished = '/aerial/get_up' } },
		},
		heel_volley = {
			entering_state = function(self)
				align_boot(self)
				local west<const> = self.facing > 64 and self.facing < 192
				self.timelines:play('kick_pose', west and clips.heel_west or clips.heel_east)
			end,
			timelines = { kick_pose = { autoplay = false, on_finished = '/aerial/heel_follow' } },
		},
		heel_follow = {
			entering_state = function(self)
				release(self, 0x80, 63, 0x200000)
				local west<const> = self.facing > 64 and self.facing < 192
				self.timelines:play('kick_pose', west and clips.heel_west_follow or clips.heel_east_follow)
			end,
			timelines = { kick_pose = { autoplay = false, on_finished = '/aerial/knee_recovery' } },
		},
		knee_recovery = {
			timelines = { kick_pose = { play_options = clips.knee_recovery, on_finished = '/ready' } },
		},
		scissors = {
			entering_state = function(self)
				align_boot(self)
				local west<const> = self.facing > 64 and self.facing < 192
				self.timelines:play('kick_pose', west and clips.scissors_west or clips.scissors_east)
			end,
			timelines = { kick_pose = { autoplay = false, on_finished = '/aerial/scissors_follow' } },
		},
		scissors_follow = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				if match.owner == self then kick.launch(match, self, self.target, 63, 0x1e0000) end
				local west<const> = self.facing > 64 and self.facing < 192
				self.timelines:play('kick_pose', west and clips.scissors_west_follow or clips.scissors_east_follow)
			end,
			timelines = { kick_pose = { autoplay = false, on_finished = '/ready' } },
		},
	},
}

return { begin = begin, state = state }
