local stagger<const> = {}
require('globals')
local linear<const> = require('cartlib/easing').linear
local ease_out_quad<const> = require('cartlib/easing').ease_out_quad
local ease_out_back<const> = require('cartlib/easing').ease_out_back
local smoothstep<const> = require('cartlib/easing').smoothstep
local combat_pose<const> = require('combat_pose')
local color<const> = require('cartlib/color')
local timeline<const> = require('cartlib/timeline/timeline')
local round_number<const> = math.round
local stagger_timelineprefix<const> = 'p3.stagger.'
local immediate_text_opts<const> = { typed = false, snap = true }

local presets<const> = {
	calm = {
		offset = 0.15,
		bg_duration = 0.18,
		pose_duration = 0.2,
		text_duration = 0.18,
		bg_brightness = 0.75,
		pose_from = 0.98,
		pose_to = 1.0,
		pose_text_nudge = 1,
		bg_ease = 'quad',
		pose_ease = 'quad',
		text_ease = 'quad',
	},
	combat = {
		offset = 0.2,
		bg_duration = 0.16,
		pose_duration = 0.2,
		text_duration = 0.16,
		bg_brightness = 0.78,
		pose_from = 0.985,
		pose_to = 1.0,
		pose_text_nudge = 2,
		bg_ease = 'quad',
		pose_ease = 'quart',
		text_ease = 'quad',
	},
	urgent = {
		offset = 0.1,
		bg_duration = 0.12,
		pose_duration = 0.18,
		text_duration = 0.14,
		bg_brightness = 0.7,
		pose_from = 0.97,
		pose_to = 1.0,
		pose_text_nudge = 2,
		bg_ease = 'quad',
		pose_ease = 'back',
		text_ease = 'quad',
	},
}

local ease_out_quart<const> = function(u)
	local x<const> = 1 - u
	return 1 - (x * x * x * x)
end

local resolve_ease<const> = function(kind)
	if kind == 'quad' then
		return ease_out_quad
	end
	if kind == 'back' then
		return ease_out_back
	end
	if kind == 'quart' then
		return ease_out_quart
	end
	return smoothstep
end

local tween_u<const> = function(time, start_time, duration, ease)
	local u = (time - start_time) / duration
	u = linear(u)
	return ease(u)
end

local stagger_track<const> = function(target, params, _event, time_seconds)
	local cfg<const> = params.cfg
	local t<const> = time_seconds
	local bg<const> = params.bg
	local text_main<const> = params.text_main
	local text_choice<const> = params.text_choice
	local text_prompt<const> = params.text_prompt
	local bg_ease<const> = params.bg_ease
	local pose_ease<const> = params.pose_ease
	local text_ease<const> = params.text_ease
	local text_active<const> = text_main ~= nil and text_main:is_typing()

	target.stagger_blocked = t < cfg.text_start

	if bg then
		local u<const> = tween_u(t, cfg.bg_start, cfg.bg_duration, bg_ease)
		local brightness<const> = cfg.bg_from + ((cfg.bg_to - cfg.bg_from) * u)
		bg.color = color.mix_rgb_with_alpha(p3_black_color, params.bg_base_color, round_number(brightness * 255), 1)
	end

	local poses<const> = params.pose_targets
	if poses then
		local u<const> = tween_u(t, cfg.pose_start, cfg.pose_duration, pose_ease)
		local scale<const> = cfg.pose_from + ((cfg.pose_to - cfg.pose_from) * u)
		local nudge<const> = text_active and params.pose_text_nudge or 0
		for i = 1, #poses do
			local entry<const> = poses[i]
			combat_pose.write(entry.visual, entry.base_x, entry.base_y + nudge, scale, scale,
				entry.weight, target.combat_parallax_offset_base_y)
		end
	end

	if not params.text_started and t >= cfg.text_start then
		if params.text_lines then
			text_main:set_text(params.text_lines, params.text_options)
		end
		if params.text_choice_lines then
			text_choice:set_text(params.text_choice_lines, immediate_text_opts)
		end
		if params.text_prompt_lines then
			text_prompt:set_text(params.text_prompt_lines, immediate_text_opts)
		end
		params.text_started = true
	end

	local text_u<const> = tween_u(t, cfg.text_start, cfg.text_duration, text_ease)
	if target.dialogue_box then target.dialogue_box.accent = text_u end
	local text_brightness<const> = cfg.text_from + ((cfg.text_to - cfg.text_from) * text_u)
	local text_level<const> = round_number(text_brightness * 255)
	if text_main then
		text_main.text_component.color = color.mix_rgb_with_alpha(p3_black_color, params.text_main_base_color, text_level, 1)
	end
	if text_choice then
		text_choice.text_component.color = color.mix_rgb_with_alpha(p3_black_color, params.text_choice_base_color, text_level, 1)
	end
	if text_prompt then
		text_prompt.text_component.color = color.mix_rgb_with_alpha(p3_black_color, params.text_prompt_base_color, text_level, 1)
	end
end

local ensure_timeline<const> = function(owner, preset_id, cfg)
	local timeline_id<const> = stagger_timelineprefix .. preset_id
	if owner.timelines:get(timeline_id) then
		return timeline_id
	end
	local total<const> = cfg.text_start + cfg.text_duration
	owner.timelines:define(timeline_id, {
		continuous = true,
		phase = 'presentation',
		playback_mode = 'once',
		duration_ms = total * 1000,
		tracks = {
			{ kind = 'sample', apply = stagger_track },
		},
	})
	return timeline_id
end

local build_pose_targets<const> = function(pose_targets, owner)
	if not pose_targets then
		return nil
	end
	local entries<const> = {}
	for i = 1, #pose_targets do
		local obj<const> = pose_targets[i]
		entries[#entries + 1] = {
			visual = obj,
			base_x = owner.combat_maya_a_base_x,
			weight = (10 - owner.combat_parallax_momentum_steps) / 15,
			base_y = owner.combat_maya_a_base_y,
		}
	end
	return entries
end

function stagger.play(owner, preset_id, opts)
	local cfg<const> = presets[preset_id]
	opts = opts or {}
	local timelinecfg<const> = {
		bg_start = 0,
		bg_duration = cfg.bg_duration,
		pose_start = cfg.offset,
		pose_duration = cfg.pose_duration,
		text_start = 0,
		text_duration = cfg.text_duration,
		bg_from = 1,
		bg_to = cfg.bg_brightness,
		pose_from = cfg.pose_from,
		pose_to = cfg.pose_to,
		text_from = 0,
		text_to = 1,
	}
	local timeline_id<const> = ensure_timeline(owner, preset_id, timelinecfg)
	local bg<const> = opts.bg
	local text_main<const> = opts.text_main
	local text_choice<const> = opts.text_choice
	local text_prompt<const> = opts.text_prompt
	local text_main_base_color
	local text_choice_base_color
	local text_prompt_base_color

	if bg then
		local base<const> = bg.color
		timelinecfg.bg_base_color = base
		timelinecfg.bg_from = 1
		if opts.bg_dim ~= nil and not opts.bg_dim then
			timelinecfg.bg_to = 1
		elseif opts.bg_brightness ~= nil then
			timelinecfg.bg_to = opts.bg_brightness
		end
		bg.color = base
	end

	if text_main then
		text_main_base_color = text_main.text_component.color
		text_main.text_component.color = p3_black_color
	end
	if text_choice then
		text_choice_base_color = text_choice.text_component.color
		text_choice.text_component.color = p3_black_color
		text_choice:set_highlighted_line(nil)
	end
	if text_prompt then
		text_prompt_base_color = text_prompt.text_component.color
		text_prompt.text_component.color = p3_black_color
	end

	if opts.text_lines == nil and text_main then
		text_main:set_text({}, { typed = false, snap = true })
		text_main:set_highlighted_line(nil)
	end

	owner.stagger_blocked = timelinecfg.text_start > 0
	owner.timelines:stop(timeline_id)
	owner.timelines:play(timeline_id, {
		rewind = true,
		snap_to_start = true,
		params = {
			cfg = timelinecfg,
			bg = bg,
			bg_base_color = timelinecfg.bg_base_color,
			pose_targets = build_pose_targets(opts.pose_targets, owner),
			text_main = text_main,
			text_choice = text_choice,
			text_prompt = text_prompt,
			text_lines = opts.text_lines,
			text_choice_lines = opts.text_choice_lines,
			text_prompt_lines = opts.text_prompt_lines,
			text_typed = opts.text_typed,
			text_options = { typed = opts.text_typed, snap = not opts.text_typed },
			text_started = false,
			text_main_base_color = text_main_base_color,
			text_choice_base_color = text_choice_base_color,
			text_prompt_base_color = text_prompt_base_color,
			pose_text_nudge = opts.pose_text_nudge or cfg.pose_text_nudge or 0,
			bg_ease = resolve_ease(cfg.bg_ease),
			pose_ease = resolve_ease(cfg.pose_ease),
			text_ease = resolve_ease(cfg.text_ease),
		},
	})
end

return stagger
