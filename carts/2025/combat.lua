local world_object<const> = require('cartlib/world/world_object')
local combat<const> = {}
local director_definition_id<const> = 'p3.combat.director'
local combat_director_fsm_id<const> = 'p3.combat.director.fsm'
combat.director_definition_id = director_definition_id
require('globals')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local gp0<const> = require('cartlib/gx/gp0')
local prefab<const> = require('cartlib/world/prefab')
local story<const> = require('story')
local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')
local timeline<const> = require('cartlib/timeline/timeline')
local timelinebuilders<const> = require('timelinebuilders')
local combat_pose<const> = require('combat_pose')
local input<const> = require('cartlib/input/input')
local gameplay_clock<const> = require('cartlib/clock').gameplay
local slash_component<const> = require('slash_component')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local smoothstep<const> = require('cartlib/easing').smoothstep
local pingpong01<const> = require('cartlib/easing').pingpong01
local sin<const> = math.sin
local pi<const> = math.pi
local immediate_text_opts<const> = { typed = false, snap = true }
local prompt_select<const> = { '(A) select' }
local hit_text<const> = { 'RAAK!' }
local dodge_text<const> = { 'ONTWIJKT!' }
local all_out_text<const> = { 'Het monster lijkt rijp voor de sloop!' }
local all_out_choice<const> = { 'ALL-OUT-ATTACK!!' }
local prompt_attack<const> = { '(A) ATTACK' }

local results<const> = require('results')
local effects<const> = require('combat_effects')
local ease_out_back<const> = require('cartlib/easing').ease_out_back

local all_out_shake<const> = timelinebuilders.build_all_out_shake(combat_all_out_frame_count)
local combat_all_out_prompt_timeline_id<const> = 'combat_all_out_prompt'

local apply_all_out_prompt_portrait<const> = function(self, frame)
	local portrait<const> = self.all_out_portrait
	local x, y, scale
	if frame < combat_portrait_in_frames then
		local eased<const> = smoothstep(frame / (combat_portrait_in_frames - 1))
		x = self.portrait_start_x + (portrait.attachment_ox - self.portrait_start_x) * eased
		y = self.portrait_y + 20 - 20 * eased
		scale = 0.9 + (1.08 - 0.9) * eased
	else
		local u<const> = (frame - combat_portrait_in_frames) / (combat_portrait_settle_frames - 1)
		scale = 1.08 + (1 - 1.08) * smoothstep(u)
		x = portrait.attachment_ox
		y = self.portrait_y + sin(u * pi) * 6
	end
	portrait:set_presentation_affine(scale, 0, 0, scale, x - portrait.attachment_ox, y - portrait.attachment_oy)
end

local apply_burst<const> = function(target, frame)
	local dx<const>, dy<const> = all_out_shake(frame)
	local scale
	local remaining<const> = combat_all_out_frame_count - frame
	if frame < 8 then
		scale = 0.3 + 0.7*ease_out_back(frame/8)
	elseif remaining <= 8 then
		scale = 0.2 + 0.8*smoothstep((remaining-1)/7)
	else
		scale = 1 + 0.10*sin((frame-8)*pi/4)
	end
	local cloud<const> = target.all_out
	cloud:set_presentation_affine(scale,0,0,scale,dx+160*(1-scale),dy+120*(1-scale))
	local layer<const> = target.effects
	layer.frame = frame
	layer.x = 160+dx
	layer.y = 120+dy
end

local combat_director<const> = {}
combat_director.__index = combat_director
setmetatable(combat_director, { __index = world_object })

function combat_director:ctor()
	self.slash_visual = self:get_component(slash_component)
end

local combat_hover_track<const> = function(target, _params, _event, time_seconds)
	local w<const> = pingpong01((time_seconds / combat_monster_hover_period_seconds) + 0.25)
	local hover<const> = (smoothstep(w) - 0.5) * 2 * combat_monster_hover_amp
	local camera_y<const> = target.camera_y - hover
	combat_pose.write(target.monster, target.combat_monster_base_x, target.combat_monster_base_y + hover,
		1, 1, target.enemy_weight, camera_y)
	combat_pose.write(target.maya_a, target.combat_maya_a_base_x, target.combat_maya_a_base_y,
		1, 1, target.hero_weight, camera_y)
end

function combat_director:start_combat(node_id, skip_fade_in)
	self.encounter = story[node_id]
	self.skip_combat_fade_in = skip_fade_in
	self:emit('combat.start', { monster_imgid = self.encounter.monster_imgid })
end

local set_momentum<const> = function(self, steps)
	local momentum<const> = math.max(-combat_parallax_momentum_limit_steps, math.min(steps, combat_parallax_momentum_limit_steps))
	self.combat_parallax_momentum_steps = momentum
	self.camera_y = (11 - momentum) / 10
	self.enemy_weight = -(10 + momentum) / 15
	self.hero_weight = (10 - momentum) / 15
end

local prompt_ready<const> = function(self)
	self.text_prompt:set_text(self.prompt, immediate_text_opts)
	self.text_choice:set_highlighted_line(self.choice_index - 1)
end

local type_prompt<const> = function(self)
	local main<const> = self.text_main
	if main:is_typing() then
		main:type_next()
		if not main:is_typing() then prompt_ready(self) end
	end
end

local reveal_prompt<const> = function(self)
	if self.text_main:is_typing() then
		self.text_main:reveal_text()
		input.consume(1, gameplay_clock, 'b')
		prompt_ready(self)
	end
end

function combat.define_fsm()
	local states<const> = {}

	states.idle = {
		on = {
			['combat.start'] = {
				go = function(self)
					if self.skip_combat_fade_in then
						return '/combat_init'
					end
					return '/combat_fade_in'
				end,
			},
		},
		entering_state = function(self)
			hide_combat_visuals(self.combat_visuals)
		end,
	}

	states.combat_done = {
		entering_state = function(self)
			self:emit('combat.end', { rewards = self.rewards })
			return '/idle'
		end,
	}

	local finish_combat_exchange<const> = function(self)
		local node<const> = self.encounter
		if self.combat_round_index > #node.rounds then
			self.rewards = node.rewards[self.combat_points + 1]
			return '/combat_all_out_prompt'
		end
		return '/combat_round'
	end

	states.combat_fade_in = {
		timelines = {
			combat_fade = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_fade_frame_count),
					frame_duration = combat_fade_frame_duration,
					apply = timelinebuilders.apply_combat_fade_frames,
				},
				on_finished = '/combat_init'
			},
		},
		entering_state = function(self)
			clear_texts(self.texts)
			local transition_visual<const> = self.transition_visual
			hide_transition_layers(transition_visual)
			local overlay<const> = transition_visual.overlay
			overlay.owner.visible = true
			overlay.color = 0
			overlay.blend_mode = gp0.draw_mode_blend_subtract
			overlay.blend_color = 0
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_init' },
		},
		exiting_state = function(self)
			local overlay<const> = self.transition_visual.overlay
			overlay.owner.visible = false
			overlay.color = 0
			overlay.blend_color = 0
		end,
	}

	states.combat_init = {
		entering_state = function(self)
			local node<const> = self.encounter
			clear_texts(self.texts)
			reset_text_colors(self)
			hide_transition_layers(self.transition_visual)

			self.background.owner.visible = false

			self.combat_round_index = 1
			self.combat_points = 0

			local monster<const> = self.monster
			atlas.load(image.atlas_id(node.monster_imgid))
			monster:set_imgid(node.monster_imgid)
			monster.owner.visible = false
			monster.color = p3_white_color
			monster:set_presentation_order(0)
			local maya_a<const> = self.maya_a
			maya_a:set_imgid('maya_a')
			maya_a.owner.visible = false
			maya_a:set_presentation_order(0)

			local all_out<const> = self.all_out
			all_out.owner.visible = false
			all_out:set_presentation_origin(0, 0)
			all_out:set_presentation_order(0)

			local maya_b<const> = self.maya_b
			maya_b:set_imgid('maya_b')
			maya_b.owner.visible = true
			maya_b.color = p3_white_color
			maya_b:set_presentation_order(0)

			set_momentum(self, 0)
			timelinebuilders.prepare_combat(self)
			return '/combat_intro'
		end,
	}

	states.combat_intro = {
		timelines = {
			combat_intro = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_intro_maya_b_frames + combat_intro_reveal_frames),
					frame_duration = combat_intro_frame_duration,
					apply = timelinebuilders.apply_combat_intro_frames,
				},
				on_finished = '/combat_round',
			},
		},
		entering_state = function(self)
			self.effects:set_draw_function(effects.intro)
			self.effects.owner.visible = true
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_round' },
		},
		exiting_state = function(self)
			self.effects.owner.visible = false
			self.monster.owner.visible = true
			self.maya_a.owner.visible = true
			self.maya_b.owner.visible = false
		end,
	}

	states.combat_round = {
		timelines = {
			[combat_hover_timeline_id] = {},
			round_text = {
				def = {
					phase = 'presentation', duration_ms = combat_round_text_ms,
					tracks = { { kind = 'sample', apply = timelinebuilders.round_text } },
				},
			},
		},
		entering_state = function(self)
			local node<const> = self.encounter
			local round<const> = node.rounds[self.combat_round_index]
			self.prompt = prompt_select
			self.text_main:set_text(round.prompt)
			set_choice_options(self, round.options)
		end,
		update = type_prompt,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'up[jp]',
				go = function(self)
					self.choice_index = math.max(1, self.choice_index - 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{
				pattern = 'down[jp]',
				go = function(self)
					local node<const> = self.encounter
					local round<const> = node.rounds[self.combat_round_index]
					self.choice_index = math.min(#round.options, self.choice_index + 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{ pattern = 'b[jp]', go = reveal_prompt },
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.text_main:is_typing() then return end
					local node<const> = self.encounter
					local round<const> = node.rounds[self.combat_round_index]
					local option<const> = round.options[self.choice_index]
					self.combat_points = self.combat_points + option.points
					self.combat_round_index = self.combat_round_index + 1
					if option.outcome == 'hit' then
						return '/combat_hit'
					end
					return '/combat_dodge'
				end,
			},
		},
		exiting_state = reset_text_colors,
	}

	states.combat_hit = {
		timelines = {
			combat_hit = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_hit_frame_count),
					frame_duration = combat_hit_frame_duration,
					apply = timelinebuilders.apply_combat_hit_frames,
				},
				on_finished = '/combat_exchange_miss',
			},
		},
		entering_state = function(self)
			clear_texts(self.choice_prompt_texts)
			self.text_main:set_text(hit_text, immediate_text_opts)
			set_momentum(self, self.combat_parallax_momentum_steps + combat_parallax_momentum_step)
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_exchange_miss' } },
		exiting_state = function(self)
			self.slash_visual.slash_active = false
			self.monster.color = p3_white_color
		end,
	}

	states.combat_dodge = {
		timelines = {
			combat_dodge = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_dodge_frame_count),
					frame_duration = combat_dodge_frame_duration,
					apply = timelinebuilders.apply_combat_dodge_frames,
				},
				on_finished = '/combat_exchange_hit',
			},
		},
		entering_state = function(self)
			clear_texts(self.choice_prompt_texts)
			self.text_main:set_text(dodge_text, immediate_text_opts)
			self.combat_dodge_dir = -self.combat_dodge_dir
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_exchange_hit' } },
	}

	-- Only impact can flash or shake the camera. Both reactions share the
	-- lunge and recovery, with phase boundaries computed at registration.
	local exchange<const> = function(id, frames, duration, motion)
		motion.recover_frames = frames - combat_exchange_anticipate_frames - combat_exchange_lunge_frames - combat_exchange_hitstop_frames
		motion.impact_end = frames - 1 - motion.maya_hold_frames - motion.maya_recover_frames
		motion.impact_frames = motion.impact_end - combat_exchange_anticipate_frames - combat_exchange_lunge_frames + 1
		motion.maya_hold_end = motion.impact_end + motion.maya_hold_frames
		motion.maya_recover_end = frames - 1
		return {
			timelines = {
				[id] = {
					def = {
						phase = 'presentation', frames = timeline.range(frames), frame_duration = duration,
						params = motion, apply = timelinebuilders.apply_combat_exchange_frames,
					},
					on_finished = finish_combat_exchange,
				},
			},
			entering_state = function(self)
				if motion.hit then
					set_momentum(self, self.combat_parallax_momentum_steps - combat_parallax_momentum_step)
					local overlay<const> = self.transition_visual.overlay
					overlay.owner.visible = true
					overlay.blend_mode = gp0.draw_mode_blend_add
				end
			end,
			input_event_handlers = { { pattern = 'b[jp]', go = finish_combat_exchange } },
			exiting_state = function(self)
				self.maya_a.color = p3_white_color
				local overlay<const> = self.transition_visual.overlay
				overlay.owner.visible = false
				overlay.blend_color = 0
			end,
		}
	end
	states.combat_exchange_hit = exchange('combat_exchange_hit', combat_exchange_hit_frame_count, combat_exchange_hit_frame_duration, {
		hit = true,
		maya_offset_x = combat_exchange_hit_recoil_distance,
		maya_offset_y = combat_exchange_hit_recoil_lift,
		maya_hold_frames = combat_exchange_hit_recoil_hold_frames,
		maya_recover_frames = combat_exchange_hit_recoil_recover_frames,
		maya_react_scale_x = combat_exchange_hit_scale_x,
		maya_react_scale_y = combat_exchange_hit_scale_y,
	})
	states.combat_exchange_miss = exchange('combat_exchange_miss', combat_exchange_miss_frame_count, combat_exchange_miss_frame_duration, {
		hit = false,
		maya_offset_x = combat_exchange_miss_dodge_distance,
		maya_offset_y = combat_exchange_miss_dodge_lift,
		maya_hold_frames = combat_exchange_miss_dodge_hold_frames,
		maya_recover_frames = combat_exchange_miss_dodge_recover_frames,
		maya_react_scale_x = combat_exchange_miss_dodge_scale_x,
		maya_react_scale_y = combat_exchange_miss_dodge_scale_y,
	})

	states.combat_all_out_prompt = {
		timelines = {
			[combat_hover_timeline_id] = {},
			[combat_all_out_prompt_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_portrait_in_frames + combat_portrait_settle_frames),
					apply = apply_all_out_prompt_portrait,
				},
			},
		},
		entering_state = function(self)
			self.prompt = prompt_attack
			self.text_main:set_text(all_out_text)
			self.text_choice:set_text(all_out_choice, immediate_text_opts)
			self.choice_index = 1
			self.text_choice:set_highlight_jitter_enabled(true)
			local portrait<const> = self.all_out_portrait
			portrait:set_imgid('maya_v_s')
			portrait.owner.visible = true
			portrait:set_presentation_order(0)
			self.portrait_start_x = -portrait:source_width() * 0.6
			self.portrait_y = portrait.attachment_oy - portrait:source_height()
		end,
		update = type_prompt,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = reveal_prompt },
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.text_main:is_typing() then return end
					return '/combat_all_out'
				end,
			},
		},
		exiting_state = function(self)
			local portrait<const> = self.all_out_portrait
			portrait.owner.visible = false
			self.text_choice:set_highlight_jitter_enabled(false)
		end,
	}

	states.combat_all_out = {
		timelines = {
			combat_all_out = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_all_out_frame_count),
					apply = apply_burst,
				},
				on_finished = '/combat_focus',
			},
		},
		entering_state = function(self)
			clear_texts(self.texts)
			local all_out<const> = self.all_out
			atlas.load('all_out')
			all_out.owner.visible = true
			self.monster.owner.visible = false
			self.maya_a.owner.visible = false
			self.effects:set_draw_function(effects.burst)
			self.effects.owner.visible = true
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_focus' },
		},
		exiting_state = function(self)
			self.effects.owner.visible = false
			self.all_out.owner.visible = false
		end,
	}

	states.combat_focus = {
		timelines = {
			combat_focus = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_focus_zoom_frames + combat_focus_vanish_frames),
					apply = timelinebuilders.apply_combat_focus_frames,
				},
				on_finished = '/combat_victory',
			},
		},
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_victory' },
		},
	}

	states.combat_victory = {
		timelines = {
			combat_victory = {
				def = {
					phase = 'presentation',
					frames = timeline.range(combat_victory_frames),
					apply = timelinebuilders.apply_combat_victory_frames,
				},
				on_finished = '/combat_results_fade_in',
			},
		},
		entering_state = function(self)
			self.monster.owner.visible = false
			local maya<const> = self.maya_b
			maya.owner.visible = true
			maya.color = p3_white_color
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_results_fade_in' },
		},
	}

	results.register_states(states)
	fsm_library.register(combat_director_fsm_id, {
		initial = 'idle',
		timelines = {
			[combat_hover_timeline_id] = {
				def = {
					phase = 'presentation', playback_mode = 'loop',
					tracks = { { kind = 'sample', apply = combat_hover_track } },
				},
				autoplay = false,
			},
		},
		states = states,
	})
end

function combat.register_director()
	prefab.define({
		def_id = director_definition_id,
		class = combat_director,
		components = {
			slash_component.new,
			timeline_component.new,
			fsm_component.factory({ combat_director_fsm_id }),
		},
		defaults = {
			order = combat_hit_slash_order,
			player_index = 1,
			combat_dodge_dir = 1,
		},
	})
end

return combat
