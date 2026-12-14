local theme<const> = require('theme')
local background<const> = require('background')
local timing<const> = require('bmsx/assets').data_transition_config
local transition<const> = {}
local gp0<const> = require('cartlib/gx/gp0')
local heading<const> = require('pietsona_font').heading
local story<const> = require('story')
local timeline<const> = require('cartlib/timeline/timeline')
local smoothstep<const> = require('cartlib/easing').smoothstep
local color<const> = require('cartlib/color')
local round_number<const> = math.round
local fade_timeline_id<const> = 'fade'
local fade_out_frames<const> = 18
local fade_hold_frames<const> = 12
local fade_in_frames<const> = 18
local fade_frame_count<const> = fade_out_frames + fade_hold_frames + fade_in_frames
local fade_frame_duration<const> = 20
local combat_exit_fade_in_frames<const> = 18
local combat_exit_fade_in_frame_duration<const> = 32

local panel_motion<const> = function(visual, frame, in_frames, out_frames, transition)
	local panel<const> = visual.owner
	local t<const> = frame - panel.delay
	local exit<const> = frame - (transition.fade_in_start - panel.delay - out_frames)
	if t <= 0 or exit >= out_frames-1 then
		panel.visible = false
		return
	end
	local x = 0
	if t < in_frames then
		x = (panel.enter_x-visual.attachment_ox)*(1-smoothstep(t/(in_frames-1)))
	elseif exit >= 0 then
		x = (panel.exit_x-visual.attachment_ox)*smoothstep(exit/(out_frames-1))
	end
	panel.visible = true
	visual:set_presentation_origin(x, 0)
	visual.color = transition.palette[panel.palette_key]
end

local apply_transition_frame<const> = function(director, frame_index)
	local target<const> = director.transition_visual
	local fade_in_start<const> = target.fade_in_start
	target.calendar.frame = math.min(frame_index, fade_in_start - 1)
	local base<const> = target.palette.overlay
	local overlay_fade_out_start<const> = fade_in_start - timing.transition_panel_out_frames
	local overlay_color = base
	local overlay_blend_color = 0
	local background_color = theme.black
	if not director.skip_transition_fade and frame_index < timing.overgang_fade_out_frames then
		local u<const> = frame_index / (timing.overgang_fade_out_frames - 1)
		local level<const> = round_number(smoothstep(u) * 255)
		overlay_color = 0
		overlay_blend_color = level == 0 and 0 or color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)
		background_color = theme.white
	elseif frame_index >= fade_in_start then
		local u<const> = (frame_index - fade_in_start) / (timing.overgang_fade_in_frames - 1)
		local level<const> = round_number(smoothstep(u) * 255)
		overlay_color = 0
		background_color = color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)
	end
	if frame_index >= overlay_fade_out_start and frame_index < fade_in_start then
		local u<const> = (frame_index - overlay_fade_out_start) / (timing.transition_panel_out_frames - 1)
		local level<const> = round_number(smoothstep(u) * 255)
		overlay_color = color.mix_rgb_with_alpha(base, theme.black, level, 1)
	end

	director.background.color = background_color
	target.overlay.color = overlay_color
	target.overlay.blend_color = overlay_blend_color
	for i = 1, #target.panels do
		panel_motion(target.panels[i], frame_index, timing.transition_panel_in_frames, timing.transition_panel_out_frames, target)
	end
	panel_motion(target.accent, frame_index, timing.transition_accent_in_frames, timing.transition_accent_out_frames, target)
end

local apply_fade_frames<const> = function(director, frame_index)
	local target<const> = director.transition_visual
	local hold_black<const> = target.hold_black
	local fade_in_start<const> = fade_out_frames + fade_hold_frames

	local blend_level
	local background_color = theme.white
	if frame_index < fade_out_frames then
		blend_level = round_number(smoothstep(frame_index / (fade_out_frames - 1)) * 255)
	else
		if hold_black or frame_index < fade_in_start then
			blend_level = 255
		else
			blend_level = 0
			local level<const> = round_number(smoothstep((frame_index - fade_in_start) / (fade_in_frames - 1)) * 255)
			background_color = color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)
		end
	end

	director.background.color = background_color
	target.overlay.blend_color = blend_level == 0 and 0 or color.mix_rgb_with_alpha(theme.black, theme.white, blend_level, 1)

end

local dialogue_palette<const> = {
	overlay = theme.ink,
	panel_primary = theme.blue,
	panel_secondary = theme.black,
	accent = theme.cyan,
}
local combat_palette<const> = {
	overlay = theme.black,
	panel_primary = theme.black,
	panel_secondary = theme.blue,
	accent = theme.cyan,
}
local ending_palette<const> = {
	overlay = theme.blue,
	panel_primary = theme.blue,
	panel_secondary = theme.ink,
	accent = theme.cyan,
}

local palettes<const> = {
	dialogue = dialogue_palette,
	choice = dialogue_palette,
	combat = combat_palette,
	ending = ending_palette,
}

-- Select a prefix of each static program. The calendar deliberately starts
-- at -1 so that the first scheduled tick, not state entry, presents frame 0.
local new_day<const> = { snap_to_start = false }
local daypart<const> = { snap_to_start = false, frame_count = timing.transition_daypart_frames }
local fade_options<const> = { transition = { frame_count = fade_out_frames }, combat = {} }

-- A step key is evaluated on seek as well as playback. Only the time is
-- authored here; the director supplies the destination for this scene.
local background_track<const> = function(frame)
	return {
		kind = 'value', interpolation = 'step',
		keys = { { frame = frame, value = true } },
		apply = function(self)
			background.apply(self.background, self.transition_visual.next_bg)
		end,
	}
end

local hide_transition_layers<const> = function(transition_visual)
	local overlay<const> = transition_visual.overlay
	overlay.owner.visible = false
	overlay.color = 0
	overlay.blend_color = 0
	for i = 1, #transition_visual.panels do
		local panel<const> = transition_visual.panels[i]
		panel.owner.visible = false
		panel.color = 0
	end
	local accent<const> = transition_visual.accent
	accent.owner.visible = false
	accent.color = 0
end

local begin<const> = function(self)
	self.skip_hint.visible = true
	self.text_main:clear_text()
	background.show(self.background, nil)
	local overlay<const> = self.transition_visual.overlay
	overlay.owner.visible = true
	overlay.blend_mode = gp0.draw_mode_blend_subtract
	overlay.blend_color = 0
	overlay.color = 0
end

local finish<const> = function(self)
	self.skip_hint.visible = false
	self.session.node_id = story[self.session.node_id].next
	local kind<const> = story[self.session.node_id].kind
	self.skip_transition_fade = kind == 'transition'
	self.skip_combat_fade_in = kind == 'combat'
	return '/run_node'
end

local enter_card<const> = function(self)
	begin(self)
	local node<const> = story[self.session.node_id]
	local destination<const> = story[node.next]
	local visual<const> = self.transition_visual
	local card<const> = visual.calendar
	card.previous = self.session.time
	card.slot = node
	card.new_day = node.day ~= nil and (card.previous == nil or card.previous.day ~= node.day)
	if not node.day then card.ending = heading(node.label) end
	card.frame = 0
	card.owner.visible = true
	local frames<const> = card.new_day and timing.transition_new_day_frames or timing.transition_daypart_frames
	visual.fade_in_start = destination.kind == 'combat' and frames or frames - timing.overgang_fade_in_frames
	card.dock = visual.fade_in_start - 1 - timing.transition_text_out_frames
	visual.palette = palettes[node.transition_style or destination.kind]
	if self.skip_transition_fade then
		background.apply(self.background, destination.bg)
		self.background.color = theme.black
		visual.next_bg = nil
	else
		visual.next_bg = destination.bg
	end
	self.timelines:play(timing.overgang_timeline_id, card.new_day and new_day or daypart)
end

local enter_fade<const> = function(self)
	begin(self)
	local destination<const> = story[story[self.session.node_id].next]
	local visual<const> = self.transition_visual
	local options<const> = fade_options[destination.kind]
	visual.hold_black = options ~= nil
	visual.next_bg = destination.bg
	self.timelines:play(fade_timeline_id, options)
end

-- Keep the encounter current until the story background is visible again.
local finish_return<const> = function(self)
	self.skip_hint.visible = false
	local encounter<const> = story[self.session.node_id]
	self:apply_effects(self.pending_rewards)
	self.pending_rewards = nil
	self.session.node_id = encounter.next
	self.background.color = theme.white
	return '/run_node'
end

function transition.register_states(states)
	states.combat_return = {
		timelines = {
			combat_exit_fade_in = {
				def = {
					phase = 'presentation', frames = timeline.range(combat_exit_fade_in_frames),
					frame_duration = combat_exit_fade_in_frame_duration,
					tracks = {{
						kind = 'value', interpolation = 'cubic',
						keys = {
							{ frame = 0, value = 0, leave_tangent = 0 },
							{ frame = combat_exit_fade_in_frames - 1, value = 255, arrive_tangent = 0 },
						},
						apply = function(self, level)
							self.background.color = color.mix_rgb_with_alpha(theme.black, theme.white, round_number(level), 1)
						end,
					}},
				},
				on_finished = finish_return,
			},
		},
		entering_state = function(self)
			self.skip_hint.visible = true
			local encounter<const> = story[self.session.node_id]
			background.show(self.background, story[encounter.next].bg)
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = finish_return } },
	}

	states.transition = {
		timelines = {
			[timing.overgang_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(timing.transition_new_day_frames),
					apply = apply_transition_frame,
					tracks = { background_track(timing.overgang_fade_out_frames - 1) },
				},
				autoplay = false, on_finished = finish,
			},
		},
		entering_state = enter_card,
		input_event_handlers = {
			{ pattern = 'b[jp]', go = function(self)
				self.timelines:seek_to_end(timing.overgang_timeline_id)
				return finish(self)
			end },
		},
		exiting_state = function(self)
			local card<const> = self.transition_visual.calendar
			card.frame = nil
			card.previous = nil
			card.owner.visible = card.slot.day ~= nil
			self.session.time = card.slot
			hide_transition_layers(self.transition_visual)
		end,
	}
	states.fade = {
		timelines = {
			[fade_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(fade_frame_count),
					frame_duration = fade_frame_duration,
					apply = apply_fade_frames,
					tracks = { background_track(fade_out_frames + fade_hold_frames // 2) },
				},
				autoplay = false, on_finished = finish,
			},
		},
		entering_state = enter_fade,
		input_event_handlers = {
			{ pattern = 'b[jp]', go = function(self)
				self.timelines:seek_to_end(fade_timeline_id)
				return finish(self)
			end },
		},
		exiting_state = function(self)
			hide_transition_layers(self.transition_visual)
		end,
	}
end

return transition
