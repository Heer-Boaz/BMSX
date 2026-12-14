local theme<const> = require('theme')
local round_number<const> = math.round
local smoothstep<const> = require('cartlib/easing').smoothstep
local pingpong01<const> = require('cartlib/easing').pingpong01
local arc01<const> = require('cartlib/easing').arc01
local ease_out_quad<const> = require('cartlib/easing').ease_out_quad
local ease_in_quad<const> = require('cartlib/easing').ease_in_quad
local ease_out_back<const> = require('cartlib/easing').ease_out_back
local sqrt<const> = math.sqrt
local combat_pose<const> = require('combat_pose')
local color<const> = require('cartlib/color')
local timeline<const> = require('cartlib/timeline/timeline')
local combat_round_text_ms<const> = 160
local combat_fade_out_frames<const> = 10
local combat_fade_frame_count<const> = combat_fade_out_frames + 14 -- remain black until the intro
local combat_fade_frame_duration<const> = 20
local combat_intro_maya_b_frames<const> = 14
local combat_intro_reveal_frames<const> = 26
local combat_intro_frame_duration<const> = 24
local combat_intro_hold_frames<const> = 3
local combat_intro_whoosh_strength<const> = 0.15
local combat_intro_maya_b_start_scale<const> = 1.08
local combat_intro_maya_b_end_scale<const> = 0.9
local combat_intro_maya_a_scale_ratio<const> = 0.6
local combat_intro_monster_start_y_offset<const> = 32
local combat_intro_monster_arc_x<const> = 24
local combat_intro_monster_arc_y<const> = 8
local combat_intro_maya_a_arc_x<const> = -12
local combat_intro_maya_a_arc_y<const> = -4
local combat_intro_maya_b_arc_y<const> = -6
local combat_hit_frame_count<const> = 16
local combat_hit_frame_duration<const> = 24
local combat_hit_stop_frames<const> = 2
local combat_hit_peak_frames<const> = 2
local combat_hit_recover_frames<const> = 4
local combat_hit_knockback_x<const> = 22
local combat_hit_knockback_y<const> = -12
local combat_hit_shake_frames<const> = 3
local combat_hit_shake_x<const> = 9
local combat_hit_shake_y<const> = 7
local combat_hit_scale_x<const> = 0.12
local combat_hit_scale_y<const> = -0.08
local combat_hit_slash_path_start_x_ratio<const> = 0.18
local combat_hit_slash_path_start_y_ratio<const> = 0.28
local combat_hit_slash_path_end_x_ratio<const> = 0.82
local combat_hit_slash_path_end_y_ratio<const> = 0.7
local combat_hit_slash_length_ratio<const> = 0.9
local combat_hit_slash_thickness_ratio<const> = 0.06
local combat_hit_slash_peak_scale<const> = 1.45
local combat_hit_slash_visibility<const> = 0.9
local combat_hit_slash_taper_floor<const> = 0.3
local combat_dodge_frame_count<const> = 22
local combat_dodge_frame_duration<const> = 24
local combat_dodge_anticipation_frames<const> = 4
local combat_dodge_peak_frames<const> = 2
local combat_dodge_recover_frames<const> = 4
local combat_dodge_anticipation_scale_x<const> = -0.04
local combat_dodge_anticipation_scale_y<const> = 0.03
local combat_dodge_move_scale_x<const> = 0.07
local combat_dodge_move_scale_y<const> = -0.05
local combat_monster_hover_period_seconds<const> = 1.8
local combat_monster_hover_amp<const> = 3
local combat_monster_dodge_distance<const> = 64
local shake_signed<const> = require('combat_shake').signed

local motion<const> = {}

local round_text<const> = function(director, _params, _event, time_seconds)
	local level<const> = round_number(ease_out_quad(time_seconds * 1000 / combat_round_text_ms)*255)
	local tint<const> = color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)
	director.text_main.text_component.color = tint
	director.text_choice.text_component.color = tint
	director.text_prompt.text_component.color = tint
end

-- Monster dimensions and slash geometry stay fixed across all rounds.
function motion.prepare(actor)
	actor.dodge_dir = 1
	combat_pose.set_momentum(actor, 0)
	actor.monster_width = actor.monster:source_width()
	actor.monster_height = actor.monster:source_height()
	actor.maya_a_height = actor.maya_a:source_height()
	actor.maya_b_width = actor.maya_b:source_width()
	actor.maya_b_height = actor.maya_b:source_height()
	actor.monster_base_x = actor.monster.attachment_ox - actor.monster_width / 2
	actor.monster_base_y = actor.monster.attachment_oy - actor.monster_height / 3
	actor.monster_start_x = theme.width * 0.2 - actor.monster_width / 2
	actor.monster_start_y = actor.monster_base_y + combat_intro_monster_start_y_offset
	actor.monster_start_scale = math.max(1, theme.width / actor.monster_width, theme.height / actor.monster_height)
	actor.maya_a_base_x = actor.maya_a.attachment_ox
	actor.maya_a_base_y = actor.maya_a.attachment_oy - actor.maya_a_height
	actor.maya_b_base_y = actor.maya_b.attachment_oy - actor.maya_b_height

	local dx<const> = (combat_hit_slash_path_end_x_ratio - combat_hit_slash_path_start_x_ratio) * actor.monster_width
	local dy<const> = (combat_hit_slash_path_end_y_ratio - combat_hit_slash_path_start_y_ratio) * actor.monster_height
	local length<const> = sqrt(dx * dx + dy * dy)
	actor.path_nx, actor.path_ny = dx / length, dy / length
	actor.slash_length = actor.monster_width * combat_hit_slash_length_ratio
	actor.slash_thickness = actor.monster_height * combat_hit_slash_thickness_ratio
end

local intro_maya_b_motion_frames<const> = combat_intro_maya_b_frames - combat_intro_hold_frames
local dodge_move_frames<const> = combat_dodge_frame_count - combat_dodge_anticipation_frames - combat_dodge_peak_frames - combat_dodge_recover_frames
local dodge_move_end<const> = combat_dodge_anticipation_frames + dodge_move_frames
local dodge_peak_end<const> = dodge_move_end + combat_dodge_peak_frames
local hit_move_frames<const> = combat_hit_frame_count - combat_hit_stop_frames - combat_hit_peak_frames - combat_hit_recover_frames
local hit_peak_start<const> = combat_hit_stop_frames + hit_move_frames
local hit_recover_start<const> = hit_peak_start + combat_hit_peak_frames
local hit_slash_end<const> = hit_recover_start - 1

local apply_combat_intro_frames<const> = function(target, frame_index)
	target.effects.frame = frame_index
	target.effects.remaining = combat_intro_maya_b_frames + combat_intro_reveal_frames - frame_index

	if frame_index < combat_intro_maya_b_frames then
		local maya_b_width<const> = target.maya_b_width
		local maya_b_height<const> = target.maya_b_height
		local maya_b_start_scale<const> = combat_intro_maya_b_start_scale
		local maya_b_end_scale<const> = combat_intro_maya_b_end_scale
		local maya_b_base_y<const> = target.maya_b_base_y
		local maya_b_motion_frames<const> = intro_maya_b_motion_frames
		local i<const> = frame_index
		local u = 0
		if i >= combat_intro_hold_frames then
			u = (i - combat_intro_hold_frames) / (maya_b_motion_frames - 1)
		end
		local eased<const> = smoothstep(u)
		local whoosh<const> = ease_out_back(eased)
		local move<const> = eased + ((whoosh - eased) * combat_intro_whoosh_strength)
		local turn<const> = arc01(u)
		local s<const> = maya_b_start_scale + (maya_b_end_scale - maya_b_start_scale) * eased
		local right_x<const> = target.maya_b.attachment_ox + maya_b_width * move
		local x<const> = right_x - (maya_b_width * s)
		local y<const> = maya_b_base_y - (maya_b_height * (s - 1)) + (combat_intro_maya_b_arc_y * turn)

		target.maya_b:set_presentation_affine(s, 0, 0, s, x - target.maya_b.attachment_ox, y - target.maya_b.attachment_oy)

		return
	end

	local maya_a_height<const> = target.maya_a_height
	local monster_start_scale<const> = target.monster_start_scale
	local monster_start_x<const> = target.monster_start_x
	local monster_start_y<const> = target.monster_start_y
	local monster_base_x<const> = target.monster_base_x
	local monster_base_y<const> = target.monster_base_y
	local maya_a_start_scale<const> = combat_intro_maya_a_scale_ratio
	local maya_a_start_x<const> = theme.width
	local maya_a_base_x<const> = target.maya_a_base_x
	local maya_a_base_y<const> = target.maya_a_base_y
	local i<const> = frame_index - (combat_intro_maya_b_frames)
	local u<const> = i / (combat_intro_reveal_frames - 1)
	local eased<const> = smoothstep(u)
	local whoosh<const> = ease_out_back(eased)
	local move<const> = eased + ((whoosh - eased) * combat_intro_whoosh_strength)
	local turn<const> = arc01(u)

	local monster_scale<const> = monster_start_scale + (1 - monster_start_scale) * eased
	local monster_ox<const> = (target.monster_width * (monster_scale - 1)) / 2
	local monster_oy<const> = (target.monster_height * (monster_scale - 1)) / 2
	local monster_x<const> = monster_start_x + (monster_base_x - monster_start_x) * move + (combat_intro_monster_arc_x * turn) - monster_ox
	local monster_y<const> = monster_start_y + (monster_base_y - monster_start_y) * eased + (combat_intro_monster_arc_y * turn) - monster_oy

	local maya_a_scale<const> = maya_a_start_scale + (1 - maya_a_start_scale) * eased
	local maya_a_x<const> = maya_a_start_x + (maya_a_base_x - maya_a_start_x) * move + (combat_intro_maya_a_arc_x * turn)
	local maya_a_y<const> = maya_a_base_y - (maya_a_height * (maya_a_scale - 1)) + (combat_intro_maya_a_arc_y * turn)

	combat_pose.monster(target, monster_x, monster_y, monster_scale, monster_scale, target.camera_y)
	combat_pose.maya(target, maya_a_x, maya_a_y, maya_a_scale, maya_a_scale, target.camera_y)
end

local apply_combat_dodge_frames<const> = function(target, frame_index)
	local dir<const> = target.dodge_dir
	local base_x<const> = target.monster_base_x
	local move_frames<const> = dodge_move_frames
	local move_end<const> = dodge_move_end
	local peak_end<const> = dodge_peak_end

	local offset = 0
	local scale_x = 1
	local scale_y = 1
	if frame_index < combat_dodge_anticipation_frames then
		local u<const> = frame_index / (combat_dodge_anticipation_frames - 1)
		local t<const> = smoothstep(u)
		offset = -combat_monster_dodge_distance * 0.2 * t * dir
		scale_x = 1 + (combat_dodge_anticipation_scale_x * t)
		scale_y = 1 + (combat_dodge_anticipation_scale_y * t)
	elseif frame_index < move_end then
		local u<const> = (frame_index - combat_dodge_anticipation_frames) / (move_frames - 1)
		local t<const> = ease_out_quad(u)
		offset = combat_monster_dodge_distance * t * dir
		scale_x = 1 + (combat_dodge_move_scale_x * t)
		scale_y = 1 + (combat_dodge_move_scale_y * t)
	elseif frame_index < peak_end then
		offset = combat_monster_dodge_distance * dir
		scale_x = 1 + combat_dodge_move_scale_x
		scale_y = 1 + combat_dodge_move_scale_y
	else
		local u<const> = (frame_index - peak_end) / (combat_dodge_recover_frames - 1)
		local t<const> = 1 - ease_in_quad(u)
		offset = combat_monster_dodge_distance * t * dir
		scale_x = 1 + (combat_dodge_move_scale_x * t)
		scale_y = 1 + (combat_dodge_move_scale_y * t)
	end
	combat_pose.monster(target, base_x + offset, target.monster_base_y, scale_x, scale_y, target.camera_y)
end

local apply_combat_hit_frames<const> = function(target, frame_index)
	local base_x<const> = target.monster_base_x
	local base_y<const> = target.monster_base_y
	local move_frames<const> = hit_move_frames
	local peak_start<const> = hit_peak_start
	local recover_start<const> = hit_recover_start
	local slash_end<const> = hit_slash_end
	local kick = 0
	if frame_index >= combat_hit_stop_frames and frame_index < peak_start then
		local u<const> = (frame_index - combat_hit_stop_frames) / (move_frames - 1)
		kick = ease_out_quad(u)
	elseif frame_index >= peak_start and frame_index < recover_start then
		kick = 1
	elseif frame_index >= recover_start then
		local u<const> = (frame_index - recover_start) / (combat_hit_recover_frames - 1)
		kick = 1 - ease_in_quad(u)
	end

	local dx = combat_hit_knockback_x * kick
	local dy = combat_hit_knockback_y * kick
	if frame_index >= combat_hit_stop_frames and frame_index < (combat_hit_stop_frames + combat_hit_shake_frames) then
		local k<const> = frame_index - combat_hit_stop_frames
		local intensity<const> = (combat_hit_shake_frames - k) / combat_hit_shake_frames
		dx = dx + round_number(shake_signed(frame_index * 31 + 7) * combat_hit_shake_x * intensity)
		dy = dy + round_number(shake_signed(frame_index * 37 + 11) * combat_hit_shake_y * intensity)
	end

	local monster_x<const> = base_x + dx
	local monster_y<const> = base_y + dy
	local monster_scale_x<const> = 1 + (combat_hit_scale_x * kick)
	local monster_scale_y<const> = 1 + (combat_hit_scale_y * kick)

	combat_pose.monster(target, monster_x, monster_y, monster_scale_x, monster_scale_y, target.camera_y)
	local slash<const> = target.slash_visual
	local age<const> = frame_index - combat_hit_stop_frames
	local active<const> = age >= 0 and frame_index < recover_start
	target.monster.color = active and age % 2 == 1 and 0xffff3333 or theme.white
	if age <= 0 or frame_index >= slash_end then
		slash:set_draw_function(nil)
		return
	end
	local u<const> = age / (slash_end - combat_hit_stop_frames)
	local arc<const> = arc01(u)
	local center_x<const> = target.monster_width * (combat_hit_slash_path_start_x_ratio + (combat_hit_slash_path_end_x_ratio - combat_hit_slash_path_start_x_ratio) * u)
	local center_y<const> = target.monster_height * (combat_hit_slash_path_start_y_ratio + (combat_hit_slash_path_end_y_ratio - combat_hit_slash_path_start_y_ratio) * u)
	local half<const> = target.slash_length * (1 + (combat_hit_slash_peak_scale - 1) * arc) / 2
	local sx<const>, sy<const> = target.path_nx * half, target.path_ny * half
	slash.age = age
	slash.slash_x0, slash.slash_y0 = center_x - sx, center_y - sy
	slash.slash_x1, slash.slash_y1 = center_x + sx, center_y + sy
	slash.slash_thickness = target.slash_thickness * (combat_hit_slash_taper_floor + (1 - combat_hit_slash_taper_floor) * arc) * (combat_hit_slash_visibility * arc)
	slash:set_draw_function(slash.draw_visual)
end

local combat_hover_track<const> = function(target, _params, _event, time_seconds)
	local w<const> = pingpong01((time_seconds / combat_monster_hover_period_seconds) + 0.25)
	local hover<const> = (smoothstep(w) - 0.5) * 2 * combat_monster_hover_amp
	local camera_y<const> = target.camera_y - hover
	combat_pose.monster(target, target.monster_base_x, target.monster_base_y + hover,
		1, 1, camera_y)
	combat_pose.maya(target, target.maya_a_base_x, target.maya_a_base_y,
		1, 1, camera_y)
end

motion.fade = {
	phase = 'presentation', frames = timeline.range(combat_fade_frame_count),
	frame_duration = combat_fade_frame_duration,
	tracks = {{
		kind = 'value', interpolation = 'cubic',
		keys = {
			{ frame = 0, value = 0, leave_tangent = 0 },
			{ frame = combat_fade_out_frames - 1, value = 255, arrive_tangent = 0 },
		},
		apply = function(stage, value)
			local level<const> = round_number(value)
			stage.overlay.blend_color = level == 0 and 0 or color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)
		end,
	}},
}
motion.intro = {
	phase = 'presentation',
	frames = timeline.range(combat_intro_maya_b_frames + combat_intro_reveal_frames),
	frame_duration = combat_intro_frame_duration,
	apply = apply_combat_intro_frames,
	tracks = {{
		kind = 'value', interpolation = 'step',
		keys = {
			{ frame = 0, value = false },
			{ frame = combat_intro_maya_b_frames, value = true },
		},
		apply = function(stage, revealed)
			stage.monster.owner.visible = revealed
			stage.maya_a.owner.visible = revealed
			stage.maya_b.owner.visible = not revealed
		end,
	}},
}
motion.hit = {
	phase = 'presentation',
	frames = timeline.range(combat_hit_frame_count),
	frame_duration = combat_hit_frame_duration,
	apply = apply_combat_hit_frames,
	tracks = {{
		kind = 'event',
		keys = { { frame = combat_hit_stop_frames, direction = 'forward', event = 'combat.monster.hit' } },
	}},
}
motion.dodge = {
	phase = 'presentation',
	frames = timeline.range(combat_dodge_frame_count),
	frame_duration = combat_dodge_frame_duration,
	apply = apply_combat_dodge_frames,
	tracks = {{
		kind = 'event',
		keys = { { frame = combat_dodge_anticipation_frames, direction = 'forward', event = 'combat.miss' } },
	}},
}
motion.hover = {
	phase = 'presentation', playback_mode = 'loop',
	tracks = { { kind = 'sample', apply = combat_hover_track } },
}
motion.round_text = {
	phase = 'presentation', duration_ms = combat_round_text_ms,
	tracks = { { kind = 'sample', apply = round_text } },
}

return motion
