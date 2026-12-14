local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local clips<const> = require('content/kick_poses')
local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')

-- CB0C / CB98: the body travels even if another player has won the ball.
-- Contact belongs to the authored frame, not to the sprite number.
local sample<const> = function(self, frame, clip)
	local pose<const> = clip.poses[frame + 1]
	if clip.stride then
		self.action, self.pose_stride = pose, clip.stride
		return
	end
	if clip.dx then
		self.x = self.x + clip.dx
		self.kick_graphic = pose
		if self.has_ball then
			local ball<const> = self.scene.members.match.ball
			ball.x = (self.x << 16) | (ball.x & 65535)
			ball.y = (self.y << 16) | (ball.y & 65535)
			ball.z = (0x100 << 16) | (ball.z & 65535)
		end
		return
	end
	self.draw_z = clip.heights[frame + 1]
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
	if pose.kick then kick.launch(match, self, self.target, 63, 0x1a0000) end
end

local clear_pose<const> = function(self)
	self.action, self.pose_stride, self.draw_z, self.kick_graphic = 0, 8, 0, 0
end

return {
	transport = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(clips.duration), apply = sample },
	clear = clear_pose,
}
