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
local entered<const> = 0x80
local before_rear<const>, between_posts<const>, below_roof<const>, enclosed<const> = 4, 2, 1, 7

-- Only the defending end participates in a goal. A keeper carried over
-- the line by a Hyper shot can hit this same net before the goal is awarded.
function goal_net.register()
	prefab.define({
		def_id = 'goal_net', class = goal_net, components = {timeline_component.new},
		defaults = { planes = 0, graphic = 0, x = 0, draw_x = 0, draw_y = near_post, draw_z = 0, mirror = false },
	})
end

function goal_net:bind()
	self.motion = self.timelines:register('deformation', clips.soft.def)
	self.timelines:register('deformation', clips.medium.def)
	self.timelines:register('deformation', clips.hard.def)
	self.timelines:register('deformation', clips.powered.def)
end

function goal_net:enter_goal()
	self.planes = entered | enclosed
end

local strike<const> = function(net, ball)
	local speed<const> = s16(ball.speed)
	local reaction<const> = ball.flags & flags.powered ~= 0 and clips.powered
		or (speed < 40 and clips.soft or (speed < 64 and clips.medium or clips.hard))
	net.reaction, net.recoil, net.entry_speed = reaction, false, ball.speed
	net.mirror = ball.x >= 0
	net.x = net.mirror and 0x1c80 or -0x1c80
	net.section = clips.sections[math.max(0, math.min(2, (ball.y // 65536 - near_post) // 512))]
	ball.vz = 0
	net.timelines:play('deformation', reaction)
end

-- 2c7a8: the last drawing still counts as a release turn. Ordinary
-- shots also have to cross back through the rear plane after reversing.
local rebound<const> = function(net, ball, slot)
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
	slot.base, slot.frame = net.reaction.spray_base, net.reaction.debris_frame
	slot.effect = nil
	ball.flags = ball.flags & ~flags.in_net
end

-- Task 40 samples the speed after the sides and roof have been resolved.
function goal_net:deform(ball, slot)
	if slot.starting then
		slot.starting = false
		strike(self, ball)
	else
		if self.motion.playing then self.timelines:advance('deformation') end
		if not self.motion.playing then
			self.draw_x = self.x
			local shift<const> = self.reaction.exit_shift
			self.x = s16(self.x + (ball.x < 0 and -shift or shift))
		end
	end
	rebound(self, ball, slot)
end

-- 12D62 sets the contact bit even if all eleven effects are busy.
-- The keeper continues carrying the ball without an ordinary ricochet.
function goal_net:carry(ball, keeper_x)
	if math.abs(keeper_x) >= rear and ball.flags & flags.in_net == 0 then
		ball.flags = ball.flags | flags.in_net
		sound.play(cues.powered_net_impact)
		self.scene.members.match.field_effects:reserve(self, keeper_x, ball.y // 65536)
	end
end

-- 7DAE latches entry before the scoring gate. Even a dead ball can
-- stretch the back of the net; only a fresh crossing tests the frame.
function goal_net:advance(ball)
	local depth<const> = math.abs(ball.x // 65536)
	if depth <= goal_line then
		self.planes = 0
		return false
	end
	-- 7D04 keeps the entry bit separately from the last three plane tests.
	-- A ball can have crossed the rear plane without entering the mouth.
	local previous<const> = self.planes & enclosed
	local inside<const> = self.planes & entered ~= 0

	-- 7E06–7E44: without a free field effect the ball reflects immediately,
	-- one unit inside the rear plane. The impact sound plays in either case.
	if inside and depth >= rear and ball.flags & flags.in_net == 0 then
		if self.scene.members.match.field_effects:reserve(self, ball.x // 65536, ball.y // 65536) then
			ball.flags = ball.flags | flags.in_net
		else
			local edge<const> = ball.x < 0 and 1 - rear or rear - 1
			ball.x = (edge << 16) | (ball.x & 65535)
			ball.speed = ball.speed >> 2
			ball:reflect_x()
		end
		sound.play(cues.net_impact)
	end

	-- 7E58: a side or roof bounce keeps the ball on its original side.
	local y<const> = ball.y // 65536
	local planes = ((inside or depth < rear) and before_rear or 0)
		| (y >= near_post and y < far_post and between_posts or 0)
		| (ball.z // 65536 <= roof and below_roof or 0)
	if not inside and planes == enclosed and (previous == 0 or previous == enclosed) then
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
	self.planes = planes | (self.planes & entered)
	return false
end

return goal_net
