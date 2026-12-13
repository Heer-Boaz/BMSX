local rom<const> = require('bmsx/assets')
local theme<const> = require('theme')
local game_text<const> = require('game_text')
local world_object<const> = require('cartlib/world/world_object')
local combat<const> = {}
local director_definition_id<const> = 'p3.combat.director'
local combat_director_fsm_id<const> = 'p3.combat.director.fsm'
combat.director_definition_id = director_definition_id
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local gp0<const> = require('cartlib/gx/gp0')
local prefab<const> = require('cartlib/world/prefab')
local story<const> = require('story')
local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')
local motion<const> = require('combat_motion')
local counter<const> = require('combat_counter')
local finale<const> = require('combat_finale')
local combat_hit_slash_order<const> = 650
local combat_parallax_momentum_step<const> = 1
local stage_path<const> = { 'stage' }
local combat_pose<const> = require('combat_pose')
local input<const> = require('cartlib/input/input')
local gameplay_clock<const> = require('cartlib/clock').gameplay
local slash_component<const> = require('slash_component')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local immediate_text_opts<const> = { typed = false, snap = true }
local prompt_select<const> = { '(A) select' }
local hit_text<const> = { 'RAAK!' }
local dodge_text<const> = { 'ONTWIJKT!' }
local all_out_text<const> = { 'Het monster lijkt rijp voor de sloop!' }
local all_out_choice<const> = { 'ALL-OUT-ATTACK!!' }
local prompt_attack<const> = { '(A) ATTACK' }

local results<const> = require('results')
local effects<const> = require('combat_effects')
local combat_director<const> = {}
combat_director.__index = combat_director
setmetatable(combat_director, { __index = world_object })

function combat_director:ctor()
	self.stage.slash_visual = self:get_component(slash_component)
end

function combat_director:start_combat(node_id, skip_fade_in)
	local request<const> = { node_id = node_id, skip_fade_in = skip_fade_in }
	if self.state_machines:dispatch('combat.request', request) then
		self:emit('combat.start', request)
	end
end

-- Navigation can preselect a response while typing, but confirmation is
-- only bound once the complete question is visible.
local previous_choice<const> = function(self)
	self.choice_index = math.max(1, self.choice_index - 1)
end

local next_choice<const> = function(self)
	self.choice_index = math.min(#self.choice_lines, self.choice_index + 1)
end

local reveal_prompt<const> = function(self)
	self.text_main:reveal_text()
	input.consume(1, gameplay_clock, 'b')
end

local typing<const> = function(destination, inputs)
	return {
		input_eval = 'first',
		input_event_handlers = inputs,
		update = function(self)
			local main<const> = self.text_main
			if main:is_typing() then main:type_next() end
			if not main:is_typing() then return destination end
		end,
	}
end

local choose_answer<const> = function(self)
	local round<const> = self.encounter.rounds[self.combat_round_index]
	local option<const> = round.options[self.choice_index]
	self.combat_points = self.combat_points + option.points
	self.combat_round_index = self.combat_round_index + 1
	return option.outcome == 'hit' and '/combat_hit' or '/combat_dodge'
end

function combat.define_fsm()
	local states<const> = {}

	states.idle = {
		on = {
			['combat.request'] = {
				go = function(self, _state, request)
					self.encounter = story[request.node_id]
					self.text_main:clear_text()
					self.text_choice:clear_text()
					-- The same prompt serves every round. Revealing it changes only
					-- visibility, never the glyph layout on the confirmation tick.
					self.text_prompt.visible = false
					self.text_prompt:set_text(prompt_select, immediate_text_opts)
					if request.skip_fade_in then
						return '/combat_init'
					end
					return '/combat_fade_in'
				end,
			},
		},
		entering_state = function(self)
			local stage<const> = self.stage
			stage.monster.owner.visible = false
			stage.maya_a.owner.visible = false
			stage.maya_b.owner.visible = false
			stage.all_out.owner.visible = false
			stage.all_out_portrait.owner.visible = false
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
				target_path = stage_path,
				def = motion.fade,
				on_finished = '/combat_init'
			},
		},
		entering_state = function(self)
			local overlay<const> = self.stage.overlay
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
			local overlay<const> = self.stage.overlay
			overlay.owner.visible = false
			overlay.color = 0
			overlay.blend_color = 0
		end,
	}

	states.combat_init = {
		entering_state = function(self)
			local node<const> = self.encounter
			self.background.owner.visible = false

			self.combat_round_index = 1
			self.combat_points = 0

			local stage<const> = self.stage
			atlas.load(image.atlas_id(node.monster_imgid))
			stage.monster:set_imgid(node.monster_imgid)
			stage.monster.color = theme.white
			stage.maya_b.color = theme.white
			motion.prepare(stage)
			finale.prepare(stage)
			return '/combat_intro'
		end,
	}

	states.combat_intro = {
		timelines = {
			combat_intro = {
				target_path = stage_path,
				def = motion.intro,
				on_finished = '/combat_round',
			},
		},
		entering_state = function(self)
			self.stage.effects:set_draw_function(effects.intro)
			self.stage.effects.owner.visible = true
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_round' },
		},
		exiting_state = function(self)
			self.stage.effects.owner.visible = false
			self.stage.monster.owner.visible = true
			self.stage.maya_a.owner.visible = true
			self.stage.maya_b.owner.visible = false
		end,
	}

	states.combat_round = {
		timelines = {
			combat_hover = { target_path = stage_path },
			round_text = { def = motion.round_text },
		},
		entering_state = function(self)
			local node<const> = self.encounter
			local round<const> = node.rounds[self.combat_round_index]
			self.text_main:set_text(round.prompt)
			game_text.set_choices(self, round.options)
		end,
		initial = 'typing',
		states = {
			typing = typing('/combat_round/choosing', {
				{ pattern = 'up[jp]', go = previous_choice },
				{ pattern = 'down[jp]', go = next_choice },
				{ pattern = 'b[jp]', go = reveal_prompt },
			}),
			choosing = {
				entering_state = function(self)
					self.text_prompt.visible = true
					self.text_choice:set_highlighted_line(self.choice_index - 1)
				end,
				input_eval = 'first',
				input_event_handlers = {
					{ pattern = 'up[jp]', go = function(self)
						previous_choice(self)
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end },
					{ pattern = 'down[jp]', go = function(self)
						next_choice(self)
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end },
					{ pattern = 'confirm[jp]', go = choose_answer },
				},
			},
		},
		exiting_state = function(self)
			self.text_prompt.visible = false
			self.text_choice:clear_text()
			self.text_main.text_component.color = theme.white
			self.text_choice.text_component.color = theme.white
			self.text_prompt.text_component.color = theme.white
		end,
	}

	states.combat_hit = {
		timelines = {
			combat_hit = {
				target_path = stage_path,
				def = motion.hit,
				on_finished = '/combat_exchange_miss',
			},
		},
		entering_state = function(self)
			self.text_main:set_text(hit_text, immediate_text_opts)
			combat_pose.set_momentum(self.stage, self.stage.momentum + combat_parallax_momentum_step)
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_exchange_miss' } },
		exiting_state = function(self)
			self.stage.slash_visual:set_draw_function(nil)
			self.stage.monster.color = theme.white
		end,
	}

	states.combat_dodge = {
		timelines = {
			combat_dodge = {
				target_path = stage_path,
				def = motion.dodge,
				on_finished = '/combat_exchange_hit',
			},
		},
		entering_state = function(self)
			self.text_main:set_text(dodge_text, immediate_text_opts)
			self.stage.dodge_dir = -self.stage.dodge_dir
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_exchange_hit' } },
	}

	-- Only impact can flash or shake the camera. Both reactions share the
	-- lunge and recovery, with phase boundaries computed at registration.
	local exchange<const> = function(id, program)
		return {
			timelines = {
				[id] = { target_path = stage_path, def = program, on_finished = finish_combat_exchange },
			},
			input_event_handlers = { { pattern = 'b[jp]', go = finish_combat_exchange } },
		}
	end
	states.combat_exchange_hit = exchange('combat_exchange_hit', counter.hit)
	states.combat_exchange_hit.entering_state = function(self)
		local stage<const> = self.stage
		combat_pose.set_momentum(stage, stage.momentum - combat_parallax_momentum_step)
		stage.overlay.owner.visible = true
		stage.overlay.blend_mode = gp0.draw_mode_blend_add
	end
	states.combat_exchange_hit.exiting_state = function(self)
		local stage<const> = self.stage
		stage.maya_a.color = theme.white
		stage.overlay.owner.visible = false
		stage.overlay.blend_color = 0
	end
	states.combat_exchange_miss = exchange('combat_exchange_miss', counter.miss)

	states.combat_all_out_prompt = {
		timelines = {
			combat_hover = { target_path = stage_path },
			combat_all_out_prompt = {
				target_path = stage_path,
				def = finale.all_out_prompt,
			},
		},
		entering_state = function(self)
			self.text_prompt:set_text(prompt_attack, immediate_text_opts)
			self.text_main:set_text(all_out_text)
			self.text_choice:set_text(all_out_choice, immediate_text_opts)
			self.text_choice:set_highlight_jitter_enabled(true)
			finale.show_portrait(self.stage)
		end,
		initial = 'typing',
		states = {
			typing = typing('/combat_all_out_prompt/awaiting_confirmation', {
				{ pattern = 'b[jp]', go = reveal_prompt },
			}),
			awaiting_confirmation = {
				entering_state = function(self)
					self.text_prompt.visible = true
					self.text_choice:set_highlighted_line(0)
				end,
				input_event_handlers = { { pattern = 'confirm[jp]', go = '/combat_all_out' } },
			},
		},
		exiting_state = function(self)
			self.stage.all_out_portrait.owner.visible = false
			self.text_choice:set_highlight_jitter_enabled(false)
		end,
	}

	states.combat_all_out = {
		timelines = {
			combat_all_out = {
				target_path = stage_path,
				def = finale.all_out,
				on_finished = '/combat_focus',
			},
		},
		entering_state = function(self)
			game_text.clear(self)
			local all_out<const> = self.stage.all_out
			atlas.load(rom.texture_all_out)
			all_out.owner.visible = true
			self.stage.monster.owner.visible = false
			self.stage.maya_a.owner.visible = false
			self.stage.effects:set_draw_function(effects.burst)
			self.stage.effects.owner.visible = true
		end,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = '/combat_focus' },
		},
		exiting_state = function(self)
			self.stage.effects.owner.visible = false
			self.stage.all_out.owner.visible = false
		end,
	}

	states.combat_focus = {
		timelines = {
			combat_focus = {
				target_path = stage_path,
				def = finale.focus,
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
				target_path = stage_path,
				def = finale.victory,
				on_finished = '/combat_results_fade_in',
			},
		},
		entering_state = function(self)
			self.stage.monster.owner.visible = false
			local maya<const> = self.stage.maya_b
			maya.owner.visible = true
			maya.color = theme.white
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
			combat_hover = {
				def = motion.hover,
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
		},
	})
end

return combat
