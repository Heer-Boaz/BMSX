local theme<const> = require('theme')
local round_number<const> = math.round
local smoothstep<const> = require('cartlib/easing').smoothstep
local pingpong01<const> = require('cartlib/easing').pingpong01
local ease_in_out_quad<const> = require('cartlib/easing').ease_in_out_quad
local arc01<const> = require('cartlib/easing').arc01
local ease_in_quad<const> = require('cartlib/easing').ease_in_quad
local combat_pose<const> = require('combat_pose')
local color<const> = require('cartlib/color')
local timeline<const> = require('cartlib/timeline/timeline')
local combat_exchange_anticipate_frames<const> = 3
local combat_exchange_lunge_frames<const> = 6
local combat_exchange_hitstop_frames<const> = 3
local combat_exchange_lunge_distance<const> = 160
local combat_exchange_lunge_lift<const> = 26
local combat_exchange_lunge_scale<const> = 1.42
local combat_exchange_lunge_punch<const> = 0.25
local combat_exchange_hit_impact_scale_x<const> = 0.24
local combat_exchange_hit_impact_scale_y<const> = -0.2
local combat_exchange_hit_shake_x<const> = 20
local combat_exchange_hit_shake_y<const> = 16
local combat_exchange_hit_overlay_strength<const> = 0.35
local combat_exchange_miss_dodge_bob_amp<const> = 5
local combat_exchange_miss_dodge_bob_period_frames<const> = 6
local shake_signed<const> = require('combat_shake').signed

local impact_start<const> = combat_exchange_anticipate_frames + combat_exchange_lunge_frames
local recovery_start<const> = impact_start + combat_exchange_hitstop_frames

-- The lunge and Maya's reaction overlap. Sample both from the same timeline
-- frame so shake, impact flash and both poses stay in sync when frames advance.
local apply_exchange<const> = function(target, i, reaction)
	local lunge
	if i < combat_exchange_anticipate_frames then
		lunge = -0.10 * smoothstep(i / (combat_exchange_anticipate_frames - 1))
	elseif i < impact_start then
		lunge = ease_in_out_quad((i - combat_exchange_anticipate_frames) / (combat_exchange_lunge_frames - 1))
	elseif i < recovery_start then
		lunge = 1
	else
		lunge = 1 - ease_in_quad((i - recovery_start) / reaction.return_span)
	end

	local impact_u = 0
	local maya_u = 0
	if i >= impact_start then
		if i <= reaction.impact_end then
			maya_u = smoothstep((i - impact_start) / reaction.impact_span)
			if reaction.hit then maya_u = smoothstep(maya_u) end
			impact_u = arc01(maya_u)
		elseif i <= reaction.hold_end then
			maya_u = 1
		else
			local release = smoothstep((i - reaction.hold_end) / reaction.release_span)
			if reaction.hit then release = smoothstep(release) end
			maya_u = 1 - release
		end
	end

	local forward<const> = lunge < 0 and 0 or lunge
	local monster_x = target.monster_base_x - combat_exchange_lunge_distance * forward
	local monster_y = target.monster_base_y + combat_exchange_lunge_lift * forward
	if impact_u > 0 then
		monster_x = monster_x - combat_exchange_lunge_distance * combat_exchange_lunge_punch * impact_u
		monster_y = monster_y + combat_exchange_lunge_lift * combat_exchange_lunge_punch * impact_u
	end
	local scale<const> = 1 + (lunge < 0 and 0.04 or combat_exchange_lunge_scale - 1) * lunge

	local maya_x = target.maya_a_base_x
	local maya_y = target.maya_a_base_y
	local maya_scale_x = 1
	local maya_scale_y = 1
	if maya_u > 0 then
		maya_x = maya_x + reaction.offset_x * maya_u
		maya_y = maya_y + reaction.offset_y * maya_u
		maya_scale_x = 1 + reaction.scale_x * maya_u
		maya_scale_y = 1 + reaction.scale_y * maya_u
		if not reaction.hit then
			local bob<const> = smoothstep(pingpong01((i - impact_start) / combat_exchange_miss_dodge_bob_period_frames))
			maya_y = maya_y + (bob - 0.5) * 2 * combat_exchange_miss_dodge_bob_amp
		end
	end

	if reaction.hit then
		local flash = theme.white
		local blend = 0
		if impact_u > 0 then
			maya_scale_x = maya_scale_x + combat_exchange_hit_impact_scale_x * impact_u
			maya_scale_y = maya_scale_y + combat_exchange_hit_impact_scale_y * impact_u
			if (i - impact_start) % 2 == 1 then flash = theme.cyan end
			local dx<const> = round_number(shake_signed(i * 19 + 5) * combat_exchange_hit_shake_x * impact_u)
			local dy<const> = round_number(shake_signed(i * 23 + 11) * combat_exchange_hit_shake_y * impact_u)
			monster_x, monster_y = monster_x + dx, monster_y + dy
			maya_x, maya_y = maya_x + dx, maya_y + dy
			local level<const> = round_number(combat_exchange_hit_overlay_strength * impact_u * 255)
			blend = color.mix_rgb_with_alpha(theme.black, theme.cyan, level, 1)
		end
		target.maya_a.color = flash
		target.overlay.blend_color = blend
	end

	combat_pose.monster(target, monster_x, monster_y, scale, scale, target.camera_y)
	combat_pose.maya(target, maya_x, maya_y, maya_scale_x, maya_scale_y, target.camera_y)
end

local exchange<const> = function(reaction)
	reaction.return_span = reaction.frames - 1 - recovery_start
	reaction.hold_end = reaction.frames - 1 - reaction.recovery
	reaction.impact_end = reaction.hold_end - reaction.hold
	reaction.impact_span = reaction.impact_end - impact_start
	reaction.release_span = reaction.recovery - 1
	return {
		phase = 'presentation', frames = timeline.range(reaction.frames), frame_duration = 24,
		params = reaction, apply = apply_exchange,
		tracks = {{
			kind = 'event',
			keys = { { frame = impact_start, direction = 'forward', event = reaction.hit and 'combat.maya.hit' or 'combat.miss' } },
		}},
	}
end

return {
	hit = exchange({
		frames = 22, hold = 3, recovery = 5,
		hit = true, offset_x = 28, offset_y = 36, scale_x = 0.16, scale_y = -0.12,
	}),
	miss = exchange({
		frames = 28, hold = 4, recovery = 7,
		hit = false, offset_x = -54, offset_y = 4, scale_x = -0.05, scale_y = 0.08,
	}),
}
