require('globals')
local round_number<const> = math.round
local smoothstep<const> = require('cartlib/easing').smoothstep
local pingpong01<const> = require('cartlib/easing').pingpong01
local ease_in_out_quad<const> = require('cartlib/easing').ease_in_out_quad
local arc01<const> = require('cartlib/easing').arc01
local ease_in_quad<const> = require('cartlib/easing').ease_in_quad
local combat_pose<const> = require('combat_pose')
local color<const> = require('cartlib/color')
local timeline<const> = require('cartlib/timeline/timeline')
local combat_exchange_hit_frame_count<const> = 22
local combat_exchange_hit_frame_duration<const> = 24
local combat_exchange_miss_frame_count<const> = 28
local combat_exchange_miss_frame_duration<const> = 24
local combat_exchange_anticipate_frames<const> = 3
local combat_exchange_lunge_frames<const> = 6
local combat_exchange_hitstop_frames<const> = 3
local combat_exchange_lunge_distance<const> = 160
local combat_exchange_lunge_lift<const> = 26
local combat_exchange_lunge_scale<const> = 1.42
local combat_exchange_lunge_punch<const> = 0.25
local combat_exchange_hit_recoil_distance<const> = 28
local combat_exchange_hit_recoil_lift<const> = 36
local combat_exchange_hit_recoil_hold_frames<const> = 3
local combat_exchange_hit_recoil_recover_frames<const> = 5
local combat_exchange_hit_scale_x<const> = 0.16
local combat_exchange_hit_scale_y<const> = -0.12
local combat_exchange_hit_impact_scale_x<const> = 0.24
local combat_exchange_hit_impact_scale_y<const> = -0.2
local combat_exchange_hit_shake_x<const> = 20
local combat_exchange_hit_shake_y<const> = 16
local combat_exchange_hit_overlay_strength<const> = 0.35
local combat_exchange_miss_dodge_distance<const> = -54
local combat_exchange_miss_dodge_lift<const> = 4
local combat_exchange_miss_dodge_hold_frames<const> = 4
local combat_exchange_miss_dodge_recover_frames<const> = 7
local combat_exchange_miss_dodge_bob_amp<const> = 5
local combat_exchange_miss_dodge_bob_period_frames<const> = 6
local combat_exchange_miss_dodge_scale_x<const> = -0.05
local combat_exchange_miss_dodge_scale_y<const> = 0.08
local shake_signed<const> = require('combat_shake').signed

local counter<const> = {}

local exchange_lunge_end<const> = combat_exchange_anticipate_frames + combat_exchange_lunge_frames
local exchange_hitstop_end<const> = exchange_lunge_end + combat_exchange_hitstop_frames
local apply_combat_exchange_frames<const> = function(target, frame_index, params)
	local monster_base_x<const> = target.monster_base_x
	local monster_base_y<const> = target.monster_base_y
	local maya_base_x<const> = target.maya_a_base_x
	local maya_base_y<const> = target.maya_a_base_y
	local maya_recover_frames<const> = params.maya_recover_frames
	local maya_react_scale_x<const> = params.maya_react_scale_x
	local maya_react_scale_y<const> = params.maya_react_scale_y
	local recover_frames<const> = params.recover_frames
	local lunge_end<const> = exchange_lunge_end
	local hitstop_end<const> = exchange_hitstop_end
	local impact_start<const> = lunge_end
	local impact_end<const> = params.impact_end
	local impact_frames<const> = params.impact_frames
	local maya_hold_end<const> = params.maya_hold_end

	local i<const> = frame_index
	local lunge = 0
	if i < combat_exchange_anticipate_frames then
		local u<const> = i / (combat_exchange_anticipate_frames - 1)
		lunge = -0.10 * smoothstep(u)
	elseif i < lunge_end then
		local u<const> = (i - combat_exchange_anticipate_frames) / (combat_exchange_lunge_frames - 1)
		lunge = ease_in_out_quad(u)
	elseif i < hitstop_end then
		lunge = 1.0
	else
		local u<const> = (i - hitstop_end) / (recover_frames - 1)
		lunge = 1.0 - ease_in_quad(u)
	end

	local impact_u = 0
	local maya_u = 0
	if i >= impact_start and i <= impact_end then
		local ru<const> = (i - impact_start) / (impact_frames - 1)
		maya_u = (impact_frames <= 6 and smoothstep(smoothstep(ru)) or smoothstep(ru))
		impact_u = arc01(maya_u)
	elseif i > impact_end and i <= maya_hold_end then
		maya_u = 1
	elseif i > maya_hold_end then
		local ru<const> = (i - maya_hold_end) / (maya_recover_frames - 1)
		maya_u = 1 - (maya_recover_frames <= 6 and smoothstep(smoothstep(ru)) or smoothstep(ru))
	end

	local forward = lunge
	if forward < 0 then
		forward = 0
	end

	local monster_x = monster_base_x - (combat_exchange_lunge_distance * forward)
	local monster_y = monster_base_y + (combat_exchange_lunge_lift * forward)
	if impact_u > 0 then
		monster_x = monster_x - (combat_exchange_lunge_distance * combat_exchange_lunge_punch * impact_u)
		monster_y = monster_y + (combat_exchange_lunge_lift * combat_exchange_lunge_punch * impact_u)
	end

	local s = 1
	if lunge < 0 then
		s = 1 - (0.04 * (-lunge))
	else
		s = 1 + ((combat_exchange_lunge_scale - 1) * forward)
	end

	local maya_x = maya_base_x
	local maya_y = maya_base_y
	local maya_scale_x = 1
	local maya_scale_y = 1
	local maya_flash = false
	local overlay_strength = 0
	if maya_u > 0 then
		maya_x = maya_x + (params.maya_offset_x * maya_u)
		maya_y = maya_y + (params.maya_offset_y * maya_u)
		maya_scale_x = 1 + (maya_react_scale_x * maya_u)
		maya_scale_y = 1 + (maya_react_scale_y * maya_u)
		if not params.hit then
			local bob_u<const> = smoothstep(pingpong01((i - impact_start) / combat_exchange_miss_dodge_bob_period_frames))
			maya_y = maya_y + (bob_u - 0.5) * 2 * combat_exchange_miss_dodge_bob_amp
		end
	end

	if params.hit and impact_u > 0 then
		maya_scale_x = maya_scale_x + combat_exchange_hit_impact_scale_x * impact_u
		maya_scale_y = maya_scale_y + combat_exchange_hit_impact_scale_y * impact_u
		maya_flash = (i - impact_start) % 2 == 1
		local cam_dx<const> = round_number(shake_signed(i * 19 + 5) * combat_exchange_hit_shake_x * impact_u)
		local cam_dy<const> = round_number(shake_signed(i * 23 + 11) * combat_exchange_hit_shake_y * impact_u)
		monster_x = monster_x + cam_dx
		monster_y = monster_y + cam_dy
		maya_x = maya_x + cam_dx
		maya_y = maya_y + cam_dy
		overlay_strength = combat_exchange_hit_overlay_strength * impact_u
	end

	local overlay_blend_color = 0
	if overlay_strength > 0 then
		local level<const> = round_number(overlay_strength * 255)
		overlay_blend_color = color.mix_rgb_with_alpha(p3_black_color, p3_cyan_color, level, 1)
	end

	combat_pose.monster(target, monster_x, monster_y, s, s, target.camera_y)

	combat_pose.maya(target, maya_x, maya_y, maya_scale_x, maya_scale_y, target.camera_y)

	if params.hit then
		target.maya_a.color = maya_flash and p3_cyan_color or p3_white_color
		target.overlay.blend_color = overlay_blend_color
	end

end

local exchange<const> = function(frames, duration, reaction)
	reaction.recover_frames = frames - combat_exchange_anticipate_frames - combat_exchange_lunge_frames - combat_exchange_hitstop_frames
	reaction.impact_end = frames - 1 - reaction.maya_hold_frames - reaction.maya_recover_frames
	reaction.impact_frames = reaction.impact_end - combat_exchange_anticipate_frames - combat_exchange_lunge_frames + 1
	reaction.maya_hold_end = reaction.impact_end + reaction.maya_hold_frames
	return {
		phase = 'presentation', frames = timeline.range(frames), frame_duration = duration,
		params = reaction, apply = apply_combat_exchange_frames,
	}
end

counter.hit = exchange(combat_exchange_hit_frame_count, combat_exchange_hit_frame_duration, {
	hit = true,
	maya_offset_x = combat_exchange_hit_recoil_distance,
	maya_offset_y = combat_exchange_hit_recoil_lift,
	maya_hold_frames = combat_exchange_hit_recoil_hold_frames,
	maya_recover_frames = combat_exchange_hit_recoil_recover_frames,
	maya_react_scale_x = combat_exchange_hit_scale_x,
	maya_react_scale_y = combat_exchange_hit_scale_y,
})
counter.miss = exchange(combat_exchange_miss_frame_count, combat_exchange_miss_frame_duration, {
	hit = false,
	maya_offset_x = combat_exchange_miss_dodge_distance,
	maya_offset_y = combat_exchange_miss_dodge_lift,
	maya_hold_frames = combat_exchange_miss_dodge_hold_frames,
	maya_recover_frames = combat_exchange_miss_dodge_recover_frames,
	maya_react_scale_x = combat_exchange_miss_dodge_scale_x,
	maya_react_scale_y = combat_exchange_miss_dodge_scale_y,
})

return counter
