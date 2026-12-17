local weight<const> = require('rules/highlights')
local pitch<const> = require('rules/pitch')
local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local camera<const> = require('video/camera')
local available<const> = require('game/relations').available
local claim<const> = require('services/possession').claim
local library<const> = require('cartlib/fsm/library')
local shots<const> = require('content/special_shots')

local align_ball<const> = function(ball, player)
	ball.x = (player.x << 16) | (ball.x & 65535)
	ball.y = (player.y << 16) | (ball.y & 65535)
end

local focus<const> = function(match)
	match:emit('shot_focus')
	match.special.zoom_tick = 0
end

-- Start on the receiver's field turn, which can still be the pass turn.
local begin<const> = function(match)
	local shot<const>, camera<const> = match.special, match.tracking
	local player<const> = shot.actor
	camera.lock, camera.locked = player, true
	align_ball(match.ball, player)
	match.ball.contact_delay = 0 -- 106D8
	player.face = 'knockdown' -- 106E0, shared by all three windups
	match.ball.parked = true
	if shot.variant == 2 then
		player.facing = player.side == 0 and 128 or 0
		player.z = 0
		return '/aura'
	end
	focus(match)
	if shot.variant == 0 then
		player.z = 0x50
		return '/bicycle'
	end
	player.z, camera.offset_y = 0, 0x50
	return '/overhead'
end

local leap<const> = function(match)
	local shot<const> = match.special
	-- 1079E uses the field player, not the enlarged cutaway layer.
	shot.aura, shot.graphic = nil, 0
	local player<const> = shot.actor
	player.layer2, player.layer3, player.plain = 0, 0, 0
	focus(match)
	local dx<const>, dy<const> = geo.vector(player.facing, 64)
	shot.step_x, shot.step_y = dx // 131072, dy // 131072
end

-- 10c6e: the ball drops independently until the freeze stops both tasks.
local contact<const> = function(match)
	local shot<const>, ball<const> = match.special, match.ball
	local player<const> = shot.actor
	if shot.variant == 2 then
		player.draw_z = 0
		player.z = player.z + 0x100
		align_ball(ball, player)
	end
	shot.boot, shot.drop = true, 0
	if shot.variant ~= 0 then ball.x = ball.x + ((player.side == 0 and -0xa0 or 0xa0) << 16) end
end

local freeze<const> = function(match)
	match.special.still = true
	match:emit('shot_freeze')
end

local announce<const> = function(match)
	match:emit(match.special.variant == 2 and 'hyper_call' or 'super_call')
end

local unlock<const> = function(match)
	local tracking<const> = match.tracking
	tracking.offset_y, tracking.lock, tracking.locked = 0, nil, false
	match.special.hud = true
	match:emit('shot_call_finished')
end

local release<const> = function(match)
	local shot<const>, ball<const> = match.special, match.ball
	local player<const>, hyper<const> = shot.actor, shot.variant == 2
	shot.still, shot.boot, shot.out_tick = false, false, 0
	match.flow:transition_to('/open_play')
	ball.flags = ball.flags | (hyper and ball_flags.power_mask or ball_flags.powered)
	claim(match, player)
	local heading<const> = geo.polar((player.side == 0 and -pitch.goal_line or pitch.goal_line) - player.x, 0xe00 - player.y)
	match:emit(hyper and 'hyper_release' or 'super_release')
	ball.parked = false
	ball:release(match.owner, player, heading, 64, 0)
	match.highlight=weight.shot
	if hyper then
		unlock(match)
		shot.step_x = player.side == 0 and -32 or 32
		return '/hyper_follow'
	end
	return shot.variant == 0 and '/bicycle_follow' or '/overhead_follow'
end

local finish<const> = function(match)
	local shot<const> = match.special
	local player<const> = shot.actor
	-- Each advance follows its displayed pose, including the last one.
	-- 1082E unlocks before the Hyper follow-through; 10944 and 10A18
	-- unlock after it. Never cancel a later call during the Hyper flight.
	if shot.variant == 2 then player.x = player.x + shot.step_x else unlock(match) end
	player.z, player.draw_z, shot.graphic = 0, 0, 0
	player.target, player.boost, player.primary_run = player.facing, 0, false -- 9DC4
	player:reset_face()
	return '/idle'
end

local advance_pose<const> = function(match)
	match.timelines:advance('shot_pose')
end

local stage<const> = function(def, next_state, enter)
	return {
		entering_state = enter,
		timelines = { shot_pose = { def = def, on_finished = next_state } },
		update = advance_pose,
	}
end

local register<const> = function()
	library.register('special_shot', {
		initial = 'idle',
		states = {
			idle = { on = { special_pass = '/pending' } },
			pending = { update = begin },
			bicycle = stage(shots.bicycle.windup, '/bicycle_contact'),
			overhead = stage(shots.overhead.windup, '/overhead_contact'),
			aura = stage(shots.aura, '/jump'),
			jump = stage(shots.jump, '/hyper_contact', leap),
			bicycle_contact = stage(shots.bicycle.contact, '/freeze', contact),
			overhead_contact = stage(shots.overhead.contact, '/freeze', contact),
			hyper_contact = stage(shots.hyper_contact, '/freeze', contact),
			freeze = stage(shots.freeze, '/caption', freeze),
			caption = stage(shots.caption, '/clear', announce),
			clear = stage(shots.clear, release, function(match) match.special.caption = 0 end),
			bicycle_follow = stage(shots.bicycle.follow, finish),
			overhead_follow = stage(shots.overhead.follow, finish),
			hyper_follow = stage(shots.hyper_follow, finish),
		},
	})
end

-- D262 tests an active field record. Only the automatic D266
-- route requires the captain bit. Ordinary players use costume row zero.
local receive<const> = function(match,passer,variant,purchased)
	local receiver<const> = match.landing[passer.side][1]
	if not receiver or receiver == passer or (not purchased and not receiver.captain)
		or not available(receiver) or receiver:has_tag('first_touch') then return end
	if (passer.side == 0 and receiver.x <= -0x1200) or (passer.side ~= 0 and receiver.x >= 0x1200)
		or math.abs(receiver.x) >= 0x1980 or receiver.y <= 0x100 or receiver.y >= 0x1900 or passer ~= match.owner then return end
	local dx<const>, dy<const> = receiver.x - match.ball.land_x, receiver.y - match.ball.land_y
	if (dx * dx + dy * dy ~ 0x80000000) >= (0x510000 ~ 0x80000000) then return end
	-- D2EE → 1AC50: a paid pass may finish after a whistle. Only an
	-- accepted stoppage releases the ball lock and takes over the receiver.
	if not match:has_tag('live_play') then return end
	match.ball.flags = match.ball.flags & ~ball_flags.stopped
	-- D280/D292 permit a positive record even during a kick or challenge.
	-- D304 replaces that field task; it must not resume after the shot.
	receiver.state_machines:dispatch('interrupted')
	match.ball.contact_delay = 60 -- D30A, until the receiver takes over
	match.flow:transition_to('/super_shot_cutaway')
	match.special = {
		actor = receiver, variant = variant, graphic = 0, costume = shots.costume(variant, receiver.captain and receiver.captain.member or 0),
		caption = 0, light = 128, director = match.state_machines:get_machine('special_shot'),
	}
	match.state_machines:dispatch('special_pass')
	return true
end

-- a9be -> d1fe/d266. 'WITHOUT' disables the purchased command, NOT
-- this last-seconds captain rule. The two latches are independent.
local on_pass<const> = function(match, passer)
	local score<const> = match.score
	if score.minutes ~= 0 or score.seconds < 5 or score.seconds > 20 then return end
	local tick<const> = match.field_clock + match.tick
	local hyper<const> = score.goals[0] ~= 0 and score.goals[0] == score.goals[1] and not match.hyper_used and tick & 15 == 0
	if not hyper and match.super_wait_periods>0 then return end
	if receive(match,passer,hyper and 2 or (tick&1),false) then
		if hyper then match.hyper_used=true else match.super_wait_periods=2 end
	end
end

-- 10c2c and 1089e are independent camera tasks. The return zoom
-- continues after the captain is back under normal field control.
local advance<const> = function(match)
	local shot<const>, tracking<const> = match.special, match.tracking
	if shot.director.current_id ~= 'idle' then shot.director:update() end
	if shot.out_tick then
		shot.out_tick = shot.out_tick + 1
		-- 10C5E and 10C46 yield before testing the limit. Both final
		-- steps are visible for one turn (122 outward, 30 inward).
		tracking.height = shot.out_tick <= 30 and 32 + 3 * shot.out_tick or 120
		shot.light = math.min(128, shot.out_tick * 8)
		if shot.director.current_id == 'idle' and tracking.height == 120 then match.special = nil end
	elseif shot.zoom_tick then
		local tick<const> = shot.zoom_tick
		if tick >= 15 then tracking.height = tick < 30 and 120 - 6 * (tick - 14) or 32 end
		if shot.variant == 2 then tracking.offset_y = math.min(112, 4 * tick) end
		shot.light = math.max(0, math.min(128, (30 - tick) * 8))
		shot.zoom_tick = tick + 1
		if shot.boot and not shot.still then
			local boot_height<const> = shot.variant == 2 and 0x120 or (shot.variant == 0 and 0xe0 or 0x60)
			local initial_height<const> = shot.variant == 2 and 0x1c0 or 0x160
			local height<const> = math.max(boot_height, initial_height - 32 * shot.drop)
			match.ball.z = (height << 16) | (match.ball.z & 65535)
			shot.drop = shot.drop + 1
		end
	end
end

-- 972 freezes the last submitted sprites, not a framebuffer and not the
-- camera registers. Retain the two projected commands across the caption.
local publish<const> = function(match)
	local shot<const> = match.special
	if shot.still or shot.graphic == 0 then return end
	local player<const> = shot.actor
	shot.scale, shot.col, shot.row = camera.project(match, player.x, player.y, player.z)
	if shot.boot then
		local ball<const> = match.ball
		shot.bs, shot.bcol, shot.brow = camera.project(match, ball.x // 65536, ball.y // 65536, ball.z // 65536)
	end
end

return { register = register, on_pass = on_pass, receive = receive, advance = advance, publish = publish }
