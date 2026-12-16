local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')

-- CB0C / CB98: the body travels even if another player has won the ball.
-- Contact belongs to the authored frame, not to the sprite number.
local ground<const> = function(self, pose, stride)
	self.action, self.pose_stride = pose, stride
end

-- A606 / CDD8: follow the adjusted shot heading for the whole strip.
local run<const> = function(self, pose)
	local dx<const>, dy<const> = geo.vector(self.target, self.dribble + self.boost)
	self.x, self.y = self.x + dx // 65536, self.y + dy // 65536
	self.kick_graphic = pose + (((self.facing + 16) & 255) >> 5)
end

local restart<const> = function(self, pose, stride)
	self.action, self.pose_stride = pose, stride
	self:publish_pose()
end

local heel<const> = function(self, pose, offset)
	self.action, self.pose_stride = pose + offset, 1
end

local scissors<const> = function(self, poses, direction)
	self.x = self.x + direction
	self.kick_graphic = poses[direction]
	if self.has_ball then
		local ball<const> = self.scene.members.match.ball
		ball.x = (self.x << 16) | (ball.x & 65535)
		ball.y = (self.y << 16) | (ball.y & 65535)
		ball.z = (0x100 << 16) | (ball.z & 65535)
	end
end

local flight<const> = function(self, pose, clip, evaluation)
	self.draw_z = clip.heights[evaluation.frame + 1]
	self.x, self.y = self.x + self.air_dx // 65536, self.y + self.air_dy // 65536
	local octant<const> = ((self.facing + 16) & 255) >> 5
	self.kick_graphic = pose.pose + (clip.twisting and octant >> 1 or octant)
	if not self.has_ball then return end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local x, y = self.x, self.y
	if clip.twisting then
		local dx<const>, dy<const> = geo.vector(self.facing, 0x50)
		x, y = x + dx // 65536, y + dy // 65536
	end
	ball.x, ball.y = (x << 16) | (ball.x & 65535), (y << 16) | (ball.y & 65535)
	ball.z = ((self.draw_z + clip.reach) << 16) | (ball.z & 65535)
	if pose.kick then
		if clip.twisting then self:add_tag('playing_ball') end -- B272
		kick.launch(match, self, self.target, 63, 0x1a0000)
	end
end

-- A884: carry the ball through the first drawing, then release on
-- the first sample of the second. The player finishes the jump alone.
local chip<const> = function(self, pose, clip, evaluation)
	self.draw_z = clip.heights[evaluation.frame + 1]
	self.x, self.y = self.x + self.air_dx, self.y + self.air_dy
	self.action, self.pose_stride = pose.pose + self.chip_offset, 1
	if not self.has_ball then return end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	ball.x = (self.x << 16) | (ball.x & 65535)
	ball.y = (self.y << 16) | (ball.y & 65535)
	ball.z = (self.draw_z << 16) | (ball.z & 65535)
	if pose.kick then
		kick.pass(match, self, self.x, self.y, 20, 0xa00)
		ball.contact_delay = 32 -- A8AC
	end
end

local clear_pose<const> = function(self)
	self.action, self.pose_stride, self.draw_z, self.kick_graphic = 0, 8, 0, 0
end

return {
	ground = ground, run = run, restart = restart, heel = heel,
	chip = chip, scissors = scissors, flight = flight, clear = clear_pose,
}
