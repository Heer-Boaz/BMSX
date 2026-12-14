local library<const> = require('cartlib/fsm/library')
local clips<const> = require('content/celebrations')
local motion<const> = require('game/celebration_motion')
local camera<const> = require('video/goal_camera')
local routines<const> = require('rules/celebration')
local geo<const> = require('game/geometry')
local lead<const> = require('actors/celebration/lead')
local support<const> = require('actors/celebration/support')
local duet<const> = require('actors/celebration/duet')
local defeated<const> = require('actors/celebration/defeated')

-- 9d9e: re-enter the player's field task, not a new exhibition record.
local complete<const> = function(player)
	local group<const> = player.scene.members.match.restart
	if not player.is_goalkeeper and player.attack.active_frame_work then player.state_machines:dispatch('abandon_attack') end
	if not player.is_goalkeeper then player.state_machines:dispatch('leave_position') end
	player.z, player.draw_z = 0, 0
	player.place, player.pursuing, player.gait, player.side_gait = 0, false, 0, 0
	player.boost, player.new_turn, player.held_ticks, player.has_ball = 0, true, 0, false
	player.target, player.last_face = player.facing, player.facing
	player.stride, player.idle, player.moving, player.overlay = 0, 0, false, 0
	player.kick_graphic, player.approach = 0, false
	group.pending = group.pending - 1
	return '/idle'
end

local register<const> = function()
	local states<const> = {
		idle = {
			on = {
				perform = function(self)
					local role<const> = self.celebration.role
					self.celebration.role = nil
					self.scene_frac, self.scene_step, self.layer2, self.layer3, self.draw_z = 0, 0, 0, 0, 0
					return role
				end,
			},
		},
		defeated = defeated,
		release = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				match.restart.active = false
				camera.return_to_centre(match, self)
				return '/home'
			end,
		},
		home = {
			entering_state = function(self)
				local match<const> = self.scene.members.match
				local x<const>, y<const> = motion.home(match, self)
				self.scene_step, self.scene_frac = 0, 0
				local lineup<const> = match.score.kind == routines.lineup
				motion.travel(self, x, y, 28, not lineup and 0x308, true, not lineup and self ~= match.owner)
				motion.advance(self, match)
			end,
			update = function(self)
				if not motion.advance(self, self.scene.members.match) then return '/face_ball' end
			end,
		},
		face_ball = {
			entering_state = function(self)
				self.x, self.y = self.route.x, self.route.y
				local ball<const> = self.scene.members.match.ball
				local heading<const> = (geo.polar(ball.x // 65536 - self.x, ball.y // 65536 - self.y) + 16) & 0xe0
				self.celebration.heading = heading
				-- Even a player already facing the ball submits one ready stance.
				motion.turn(self, heading)
				self:stand(((self.facing + 16) & 255) >> 5)
			end,
			update = function(self)
				local heading<const> = self.celebration.heading
				if self.facing == heading then return '/complete' end
				motion.turn(self, heading)
				self:stand(((self.facing + 16) & 255) >> 5)
			end,
		},
		complete = { entering_state = complete },
	}
	lead.register_states(states)
	support.register_states(states)
	duet.register_states(states)
	library.register('celebration', {
		initial = 'idle',
		timelines = { celebration = { def = clips.transport, autoplay = false } },
		states = states,
	})
end

return { register = register }
