local geo<const> = require('game/geometry')
local stands<const> = require('game/stands')
local kick<const> = require('game/kick')

-- CB0C / CB98: the body travels even if another player has won the ball.
-- Contact belongs to the authored frame, not to the sprite number.
local ground<const> = function(self, pose, stride)
	self.action, self.pose_stride = pose, stride
end

-- A606 / CDD8: follow the adjusted shot heading for the whole strip.
local run<const> = function(self, pose)
	local dx<const>, dy<const> = geo.vector(self.target, self.dribble + self.boost)
	self.x, self.y = self.x + (dx >>> 16), self.y + (dy >>> 16)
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
	self.x, self.y = self.x + (self.air_dx >>> 16), self.y + (self.air_dy >>> 16)
	-- CB3E precedes CE26: resolve the octant at publication, after
	-- contact can turn the head. CB52 / CBEA use the drawing's shadow
	-- flag even when the last flight sample is at ground level.
	self.action, self.pose_stride = pose.pose, clip.twisting and 4 or 8
	self.shadowless = pose.shadowless
	self.shadow_y = not pose.shadowless and self.y
	if not self.has_ball then return end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local x, y = self.x, self.y
	if clip.twisting then
		local dx<const>, dy<const> = geo.vector(self.facing, 0x50)
		x, y = x + (dx >>> 16), y + (dy >>> 16)
	end
	ball.x, ball.y = (x << 16) | (ball.x & 65535), (y << 16) | (ball.y & 65535)
	ball.z = ((self.draw_z + clip.reach) << 16) | (ball.z & 65535)
	if pose.kick then
		local heading<const> = kick.aim(self, match.field_clock + match.tick)
		-- AD82 turns the head; B0F6 continues along the old body heading;
		-- B264 keeps the twisting pose but changes the outgoing aim.
		if pose.kick == 'header' then
			self.target, self.facing = heading, heading
		elseif pose.kick == 'overhead' then
			self.target = self.facing
		elseif pose.kick == 'twisting' then
			self.target = heading
			self:add_tag('playing_ball')
		end
		kick.launch(match, self, heading, 63, 0x1a0000)
		if pose.kick ~= 'header' and stands.boot_lock then self:emit('crowd_boot_lock') end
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
		kick.field_pass(match, self, self.x, self.y, true)
		ball.contact_delay = 32 -- A8AC
	end
end

local clear_pose<const> = function(self)
	self.action, self.pose_stride, self.draw_z, self.kick_graphic = 0, 8, 0, 0
	self.shadowless, self.shadow_y = false, nil
end

return {
	ground = ground, run = run, restart = restart, heel = heel,
	chip = chip, scissors = scissors, flight = flight, clear = clear_pose,
}
