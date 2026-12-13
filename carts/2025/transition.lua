local transition<const> = {}
require('globals')
local gp0<const> = require('cartlib/gx/gp0')
local heading<const> = require('pietsona_font').heading
local story<const> = require('story')
local timeline<const> = require('cartlib/timeline/timeline')
local builders<const> = require('timelinebuilders')

local palettes<const> = {
	dialogue = p3_transition_palette_dialogue,
	choice = p3_transition_palette_choice,
	combat = p3_transition_palette_combat,
	ending = p3_transition_palette_ending,
}

-- Select a prefix of each static program. The calendar deliberately starts
-- at -1 so that the first scheduled tick, not state entry, presents frame 0.
local new_day<const> = { snap_to_start = false }
local daypart<const> = { snap_to_start = false, frame_count = transition_daypart_frames }
local fade_options<const> = { transition = { frame_count = fade_out_frames }, combat = {} }

-- A step key is evaluated on seek as well as playback. Only the time is
-- authored here; the director supplies the destination for this scene.
local background_track<const> = function(frame)
	return {
		kind = 'value', interpolation = 'step',
		keys = { { frame = frame, value = true } },
		apply = function(self)
			apply_background(self.background, self.transition_visual.next_bg)
		end,
	}
end

local begin<const> = function(self)
	self.text_main:clear_text()
	show_background(self.background, nil)
	local overlay<const> = self.transition_visual.overlay
	overlay.owner.visible = true
	overlay.blend_mode = gp0.draw_mode_blend_subtract
	overlay.blend_color = 0
	overlay.color = 0
end

local finish<const> = function(self)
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
	local frames<const> = card.new_day and transition_new_day_frames or transition_daypart_frames
	visual.fade_in_start = destination.kind == 'combat' and frames or frames - overgang_fade_in_frames
	card.dock = visual.fade_in_start - 1 - transition_text_out_frames
	visual.palette = palettes[node.transition_style or destination.kind]
	if self.skip_transition_fade then
		apply_background(self.background, destination.bg)
		self.background.color = p3_black_color
		visual.next_bg = nil
	else
		visual.next_bg = destination.bg
	end
	self.timelines:play(overgang_timeline_id, card.new_day and new_day or daypart)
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
	local encounter<const> = story[self.session.node_id]
	self:apply_effects(self.pending_rewards)
	self.pending_rewards = nil
	self.last_combat_monster_imgid = encounter.monster_imgid
	self.session.node_id = encounter.next
	self.background.color = p3_white_color
	return '/run_node'
end

function transition.register_states(states)
	states.combat_return = {
		timelines = {
			combat_exit_fade_in = {
				def = {
					phase = 'presentation', frames = timeline.range(combat_exit_fade_in_frames),
					frame_duration = combat_exit_fade_in_frame_duration,
					apply = builders.apply_combat_exit_fade_in_frames,
				},
				on_finished = finish_return,
			},
		},
		entering_state = function(self)
			local encounter<const> = story[self.session.node_id]
			show_background(self.background, story[encounter.next].bg)
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = finish_return } },
	}

	states.transition = {
		timelines = {
			[overgang_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(transition_new_day_frames),
					apply = builders.apply_transition_frame,
					tracks = { background_track(overgang_fade_out_frames - 1) },
				},
				autoplay = false, on_finished = finish,
			},
		},
		entering_state = enter_card,
		input_event_handlers = {
			{ pattern = 'b[jp]', go = function(self)
				self.timelines:seek_to_end(overgang_timeline_id)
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
					apply = builders.apply_fade_frames,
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
