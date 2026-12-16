local pitch<const> = require('rules/pitch')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local flags<const> = require('rules/ball_flags')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local s16<const> = require('game/words').signed16
local clips<const> = require('content/net_deformation')

local goal_net<const> = {}
setmetatable(goal_net, { __index = world_object })

local goal_line<const>, rear<const> = pitch.goal_line, pitch.net_rear
local near_post<const>, far_post<const>, roof<const> = pitch.near_post, pitch.far_post, pitch.crossbar
local before_rear<const>, between_posts<const>, below_roof<const>, enclosed<const> = 4, 2, 1, 7

-- Only the defending end participates in a goal. A keeper carried over
-- the line by a Hyper shot can hit this same net before the goal is awarded.
function goal_net.register()
	prefab.define({
		def_id = 'goal_net', class = goal_net, components = {timeline_component.new},
		defaults = { planes = 0, graphic = 0, x = 0, draw_x = 0, mirror = false },
	})
end

function goal_net:bind()
	self.motion = self.timelines:register('deformation', clips.soft.def)
	self.timelines:register('deformation', clips.medium.def)
	self.timelines:register('deformation', clips.hard.def)
	self.timelines:register('deformation', clips.powered.def)
end

function goal_net:enter_goal(ball)
	self.planes = enclosed
	ball.flags = ball.flags & ~flags.in_net
end

local strike<const> = function(net, ball, cue)
	local speed<const> = s16(ball.speed)
	local reaction<const> = ball.flags & flags.powered ~= 0 and clips.powered
		or (speed < 40 and clips.soft or (speed < 64 and clips.medium or clips.hard))
	net.reaction, net.recoil, net.entry_speed = reaction, false, ball.speed
	net.mirror = ball.x >= 0
	net.x = net.mirror and 0x1c80 or -0x1c80
	net.section = clips.sections[math.max(0, math.min(2, (ball.y // 65536 - near_post) // 512))]
	ball.flags, ball.vz = ball.flags | flags.in_net, 0
	net.timelines:play('deformation', reaction)
	sound.play(cue)
end

-- 2c7a8: the last drawing still counts as a release turn. Ordinary
-- shots also have to cross back through the rear plane after reversing.
local rebound<const> = function(net, ball)
	local stretched<const> = net.motion.head < net.motion.last_frame
	if ball.flags & flags.powered ~= 0 then
		if stretched then return end
	elseif not net.recoil then
		ball.vz = ball.vz - (32 << 16)
		ball.speed = (ball.speed - 10) & 65535
		if s16(ball.speed) <= 0 then
			ball:reflect_x()
			ball.speed = (net.entry_speed >> 2) + 8
			net.recoil = true
		end
		return
	else
		if ball.z // 65536 <= 0 then ball.vz = (16 << 16) | (ball.vz & 65535) end
		if math.abs(ball.x // 65536) > rear or stretched then return end
	end
	if net.motion.playing then net.timelines:stop('deformation') end
	net.reaction = nil
	ball.flags = ball.flags & ~flags.in_net
end

function goal_net:continue_impact(ball)
	self.graphic = 0
	if not self.reaction then return end
	if self.motion.playing then self.timelines:advance('deformation') end
	if not self.motion.playing then
		self.draw_x = self.x
		local shift<const> = self.reaction.exit_shift
		self.x = s16(self.x + (ball.x < 0 and -shift or shift))
	end
	rebound(self, ball)
end

-- During the carry it is the keeper, not the parked ball, that crosses
-- the rear plane. The rebound then continues without a second strike.
function goal_net:carry(ball, keeper_x)
	if math.abs(keeper_x) >= rear and ball.flags & flags.in_net == 0 then
		strike(self, ball, cues.powered_net_impact)
		rebound(self, ball)
	else
		self:continue_impact(ball)
	end
end

-- 7D04–7D5E / 7E58–7EB0: crossing from the field into all three
-- planes is a shot at goal. Entering from the side or above is a miss.
-- A bounce leaves the ball on its original side of each struck plane.
function goal_net:cross(ball, within_depth)
	local y<const> = ball.y // 65536
	local previous<const> = self.planes
	local planes = (within_depth and before_rear or 0)
		| (y >= near_post and y < far_post and between_posts or 0)
		| (ball.z // 65536 <= roof and below_roof or 0)
	if planes == enclosed and (previous == 0 or previous == enclosed) then
		self.planes = enclosed
		return true
	end
	if planes == enclosed or previous == enclosed then
		local crossed<const> = planes ~ previous
		if crossed & between_posts ~= 0 then
			planes = planes ~ between_posts
			local post<const> = y <= pitch.restart_split and near_post or far_post
			ball.y = (post << 16) | (ball.y & 65535)
			ball:reflect_y()
			ball.speed = ball.speed >> 1
		end
		if crossed & below_roof ~= 0 then
			planes = planes ~ below_roof
			ball.z = (roof << 16) | (ball.z & 65535)
			ball.vz, ball.speed = (-ball.vz) // 2, ball.speed >> 1
		end
	end
	self.planes = planes
	return false
end

function goal_net:advance(ball)
	local depth<const> = math.abs(ball.x // 65536)
	if depth <= goal_line then self.planes = 0 end
	if self.planes ~= enclosed then return self:continue_impact(ball) end

	-- Inside the goal the deforming rear mesh follows the ball (7DDE,
	-- 7E40). Resolve the sides and roof before sampling impact speed.
	local hit<const> = depth >= rear and ball.flags & flags.in_net == 0
	self:cross(ball, true)
	if hit then
		strike(self, ball, cues.net_impact)
		rebound(self, ball)
	else
		self:continue_impact(ball)
	end
end

return goal_net
