local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local routines<const> = require('rules/celebration')
local kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance

-- 173d4..174d0: the conceding side steers towards its formation with
-- signed subpixel origins and turns towards the centre, not the live ball.
local retreat<const> = function(player)
	local match<const>, part<const> = player.scene.members.match, player.celebration
	local speed<const> = player.walk*2
	local dx<const>,dy<const> = part.home_x-player.x,part.home_y-player.y
	if math.abs(dx)>speed or math.abs(dy)>speed then
		local heading<const> = geo.polar(dx,dy)
		player.facing=geo.turn_toward(player.facing,heading)
		local vx<const>,vy<const> = geo.vector(heading,speed)
		part.fx,part.fy=part.fx+vx,part.fy+vy
		player.x,player.y=part.fx//65536,part.fy//65536
		motion.stride(player,speed,kit.run,80)
		return
	end
	player.x,player.y=part.home_x,part.home_y
	local heading<const> = (geo.polar(player.x,player.y-0xe80)+128)&255
	if ((heading-player.facing+8)&255)>16 then
		player.facing=(player.facing+(((heading-player.facing)&255)<128 and 8 or -8))&255
		player:stand(((player.facing+16)&255)>>5)
		return
	end
	player.facing=heading
	return '/complete'
end

local leave_pitch_pose<const> = function(player)
	local match<const>, part<const> = player.scene.members.match, player.celebration
	if match.owner==player then
		match.tracking.lock=nil;match.tracking.locked=false;match.tracking.offset_y=0
	end
	player.layer2,player.layer3=0,0
	part.home_x,part.home_y=motion.home(match,player)
	part.fx,part.fy=(player.x<<16)|(player.x<0 and 65535 or 0),(player.y<<16)|(player.y<0 and 65535 or 0)
	return retreat(player)
end

return {
	initial = 'reaction',
	entering_state = function(self)
		self.celebration.base = ((self.facing + 16) & 255) >> 5
		self:stand(self.celebration.base)
	end,
	states = {
		reaction = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				if match.score.kind == routines.own_goal and self ~= match.owner then return '/defeated/watch' end
				if self == match.owner then match.tracking.lock, match.tracking.locked = self, true end
				self.celebration.hold = 13 + (rng(match) & 31)
			end,
			update = function(self)
				local part<const> = self.celebration
				part.hold = part.hold - 1
				if part.hold == 0 then return '/defeated/sink' end
			end,
		},
		watch = {
			update = function(self)
				if not self.scene.members.match.restart.active then return '/defeated/retreat' end
			end,
		},
		sink = {
			entering_state = function(self) self.layer2, self.layer3 = 0, 0 end,
			timelines = { celebration = { play_options = clips.sink, on_finished = '/defeated/kneel' } },
			update = function(self) self.timelines:advance('celebration') end,
		},
		kneel = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				local slot<const> = self.side * 11 + self.slot + 9
				self.graphic = kit.disappointed + self.celebration.base + (((match.tick + match.field_clock + slot) & 1) << 3)
				self.celebration.hold = clips.own_goal_hold
			end,
			update = function(self)
				local match<const> = self.scene.members.match
				if self == match.owner then
					self.celebration.hold = self.celebration.hold - 1
					if self.celebration.hold ~= 0 then return end
					match.restart.active = false
				elseif match.restart.active then return end
				return '/defeated/rise'
			end,
		},
		rise = {
			timelines = { celebration = { play_options = clips.rise, on_finished = '/defeated/retreat' } },
			update = function(self) self.timelines:advance('celebration') end,
		},
		retreat = { entering_state = leave_pitch_pose, update = retreat },
	},
}
