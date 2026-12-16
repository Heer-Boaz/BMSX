local formation<const> = require('game/formation')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance

-- 174A2 → 13738: double travel speed, ordinary field running poses.
-- Face the centre spot even when the ball is still on its way back.
local retreat<const> = function(player)
	if player:run_to_mark(player.mark_x,player.mark_y,player.walk*2) then return end
	player.moving=false
	if not player:face_restart(player.restart_heading) then return '/complete' end
end

local leave_pitch_pose<const> = function(player)
	local match<const> = player.scene.members.match
	player.layer2,player.layer3,player.idle,player.overlay=0,0,0,0
	player.mark_x,player.mark_y=formation.home(match,player)
	player.restart_heading=(geo.polar(player.mark_x,player.mark_y-0xe80)+128)&255
	player.fx,player.fy=(player.x<<16)|(player.x<0 and 65535 or 0),(player.y<<16)|(player.y<0 and 65535 or 0)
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
			timelines = { reaction = { def = clips.sink, on_finished = '/defeated/kneel' } },
			update = function(self) self.timelines:advance('reaction') end,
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
			timelines = { reaction = { def = clips.rise, on_finished = '/defeated/retreat' } },
			update = function(self) self.timelines:advance('reaction') end,
		},
		retreat = { entering_state = leave_pitch_pose, update = retreat },
	},
}
