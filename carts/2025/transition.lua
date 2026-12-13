local transition<const> = {}
require('globals')
local surface_component<const> = require('cartlib/component/surface_component')
local gp0<const> = require('cartlib/gx/gp0')
local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')
local layout<const> = require('pietsona_font').layout
local story<const> = require('story')
local timeline<const> = require('cartlib/timeline/timeline')
local timelinebuilders<const> = require('timelinebuilders')
local apply_transition_frame<const> = timelinebuilders.apply_transition_frame
local apply_fade_frames<const> = timelinebuilders.apply_fade_frames
local background_binding_ids<const> = { 'background' }

function transition.register_states(states)
	local fade_hold_black_kinds<const> = {
		transition = true,
		combat = true,
	}

	local resolve_transition_style<const> = function(node, target_kind)
		if node.transition_style then
			return node.transition_style
		end
		if target_kind == 'combat' then
			return 'combat'
		end
		if target_kind == 'ending' then
			return 'ending'
		end
		if target_kind == 'choice' then
			return 'choice'
		end
		return 'dialogue'
	end

	local build_transition_palette<const> = function(style)
		if style == 'combat' then
			return p3_transition_palette_combat
		end
		if style == 'ending' then
			return p3_transition_palette_ending
		end
		if style == 'choice' then
			return p3_transition_palette_choice
		end
		return p3_transition_palette_dialogue
	end

	local build_transition_layout<const> = function(visuals, palette)
		local panels<const> = {}
		for i = 1, #visuals.panels do
			local member<const> = visuals.panels[i]
			panels[i] = {
				color = palette[member.owner.palette_key],
				x_hold = member.attachment_ox, y = member.attachment_oy,
				x_in = member.owner.enter_x, x_out = member.owner.exit_x, offset = member.owner.delay,
			}
		end
		local accent<const> = visuals.accent
		return panels, {
			color = palette.accent, x_hold = accent.attachment_ox, y = accent.attachment_oy,
			x_in = accent.owner.enter_x, x_out = accent.owner.exit_x,
			offset = overgang_fade_out_frames - 1 - transition_accent_in_frames,
		}
	end

	local finish_transition<const> = function(self)
		local node<const> = story[self.session.node_id]
		self.session.node_id = node.next
		local next_kind<const> = story[self.session.node_id].kind
		self.skip_transition_fade = false
		if next_kind == 'combat' then
			self.skip_combat_fade_in = true
		end
		return '/run_node'
	end

	local finish_fade<const> = function(self)
		local node<const> = story[self.session.node_id]
		self.session.node_id = node.next
		local next_kind<const> = story[self.session.node_id].kind
		if next_kind == 'combat' then
			self.skip_combat_fade_in = true
		end
		if next_kind == 'transition' then
			self.skip_transition_fade = true
		end
		return '/run_node'
	end

	local finish_transition_timeline<const> = function(self, state)
		state:transition_to_next_state_if_provided(finish_transition(self))
	end

	local finish_fade_timeline<const> = function(self, state)
		state:transition_to_next_state_if_provided(finish_fade(self))
	end

	states.transition = {
		entering_state = function(self, state)
			local node<const> = story[self.session.node_id]
			self.text_main:clear_text()
			self.text_choice:clear_text()
			self.text_prompt:clear_text()
			reset_text_colors(self)
			local card<const> = self.transition_visual.calendar
			card.previous = self.session.time
			card.slot = node
			card.new_day = node.day ~= nil and (card.previous == nil or card.previous.day ~= node.day)
			if not node.day then card.ending = layout(node.label) end
			card.frame = 0
			card.owner.visible = true
			local next_node<const> = story[node.next]
			self.transition_target_bg = next_node.bg
			if not self.skip_transition_fade and self.transition_target_bg ~= nil then
				atlas.load(image.atlas_id(next_node.bg))
			end
			local style<const> = resolve_transition_style(node, next_node.kind)
			self.transition_style = style
			self.transition_palette = build_transition_palette(style)
			self.transition_panels, self.transition_accent = build_transition_layout(self.transition_visual, self.transition_palette)
			local frames<const> = card.new_day and transition_new_day_frames or transition_daypart_frames
			local fade_in_start<const> = next_node.kind == 'combat' and frames or frames - overgang_fade_in_frames
			card.dock = fade_in_start - 1 - transition_text_out_frames
			show_background(self.background, nil)
			local overlay<const> = self.transition_visual.overlay
			local background<const> = self.background
			overlay.owner.visible = true
			overlay.blend_mode = gp0.draw_mode_blend_subtract
			overlay.blend_color = 0
			overlay.color = 0
			for i = 1, #self.transition_panels do
				local panel<const> = self.transition_panels[i]
				local visual<const> = self.transition_visual.panels[i]
				visual.owner.visible = true
				visual:set_presentation_origin(panel.x_in - visual.attachment_ox, 0)
				visual.color = 0
			end
			local accent<const> = self.transition_visual.accent
			accent.owner.visible = true
			accent:set_presentation_origin(self.transition_accent.x_in - accent.attachment_ox, 0)
			accent.color = 0
			if self.skip_transition_fade then
				apply_background(self.background, self.transition_target_bg)
				background.color = p3_black_color
			else
				background.color = p3_white_color
			end
			local target<const> = {
				bg = background,
				overlay = overlay,
				panels = self.transition_visual.panels,
				accent = accent,
				calendar = card,
			}
			local transition_params<const> = {
				fade_out_frames = overgang_fade_out_frames,
				fade_in_frames = overgang_fade_in_frames,
				fade_in_start = fade_in_start,
				skip_fade_out = self.skip_transition_fade,
				palette = self.transition_palette,
				panels = self.transition_panels,
				accent = self.transition_accent,
			}
			local tracks<const> = {}
			if self.transition_target_bg ~= nil then
				tracks[1] = {
					kind = 'value',
					interpolation = 'step',
					binding = 'background',
					apply = surface_component.set_imgid,
					keys = {
						{ frame = overgang_fade_out_frames - 1, value = self.transition_target_bg },
					},
				}
			end
			self.timelines:define(overgang_timeline_id, {
				phase = 'presentation',
				frames = timeline.range(frames),
				playback_mode = 'once',
				bindings = background_binding_ids,
				target = target,
				params = transition_params,
				apply = apply_transition_frame,
				tracks = tracks,
			}, { background = background })
			-- Keep the playhead at -1: the first scheduled tick must apply frame 0.
			-- Snapping here consumes that frame during state entry and shifts the authored cadence.
			self.timelines:play(overgang_timeline_id, {
				rewind = true,
				snap_to_start = false,
			}, finish_transition_timeline, state)
		end,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'b[jp]',
				go = function(self)
					self.timelines:seek_to_end(overgang_timeline_id)
					return finish_transition(self)
				end,
			},
		},
		exiting_state = function(self)
			self.timelines:stop(overgang_timeline_id)
			local card<const> = self.transition_visual.calendar
			card.frame = nil
			card.previous = nil
			card.owner.visible = card.slot.day ~= nil
			self.session.time = card.slot
			hide_transition_layers(self.transition_visual)
		end,
	}

	states.fade = {
		entering_state = function(self, state)
			local node<const> = story[self.session.node_id]
			clear_texts(self.texts)
			reset_text_colors(self)
			local next_node<const> = story[node.next]
			local next_kind<const> = next_node.kind
			self.fade_hold_black = fade_hold_black_kinds[next_kind]
			local target_kind = next_kind
			if next_kind == 'transition' then
				target_kind = story[next_node.next].kind
			end
			self.fade_style = resolve_transition_style(next_node, target_kind)
			self.fade_palette = build_transition_palette(self.fade_style)
			local target_node = next_node
			if next_kind == 'transition' then
				target_node = story[next_node.next]
			end
			self.fade_target_bg = target_node.bg
			if self.fade_target_bg ~= nil then
				atlas.load(image.atlas_id(target_node.bg))
			end
			show_background(self.background, nil)
			hide_transition_layers(self.transition_visual)
			local overlay<const> = self.transition_visual.overlay
			local background<const> = self.background
			overlay.owner.visible = true
			overlay.color = 0
			overlay.blend_mode = gp0.draw_mode_blend_subtract
			overlay.blend_color = 0
			background.color = p3_white_color
			local target<const> = { bg = background, overlay = overlay }
			local fade_params<const> = {
				hold_black = self.fade_hold_black,
				frame_count = next_kind == 'transition' and fade_out_frames or fade_frame_count,
			}
			local tracks<const> = {}
			if not self.fade_hold_black then
				tracks[1] = {
					kind = 'value',
					interpolation = 'step',
					binding = 'background',
					apply = surface_component.set_imgid,
					keys = {
						{ frame = fade_out_frames - 1, value = self.fade_target_bg },
					},
				}
			end
			self.timelines:define(fade_timeline_id, {
				phase = 'presentation',
				frames = timeline.range(fade_params.frame_count),
				frame_duration = fade_frame_duration,
				playback_mode = 'once',
				bindings = background_binding_ids,
				target = target,
				apply = apply_fade_frames,
				params = fade_params,
				tracks = tracks,
			}, { background = background })
			self.timelines:play(fade_timeline_id, {
				rewind = true,
				snap_to_start = true,
			}, finish_fade_timeline, state)
		end,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'b[jp]',
				go = function(self)
					self.timelines:seek_to_end(fade_timeline_id)
					return finish_fade(self)
				end,
			},
		},
		exiting_state = function(self)
			self.timelines:stop(fade_timeline_id)
			hide_transition_layers(self.transition_visual)
			self.fade_hold_black = false
		end,
	}
end

return transition
