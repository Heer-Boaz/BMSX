local world_object<const> = require('cartlib/world/world_object')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local story<const> = require('story')
local combat_module<const> = require('combat')
local dialogue_module<const> = require('dialogue')
local verdict<const> = require('verdict')
local transition_module<const> = require('transition')
local combat_director_definition_id<const> = combat_module.director_definition_id
require('globals')

local routes<const> = {
	dialogue = '/dialogue', dialogue_inline = '/dialogue', choice = '/dialogue',
	transition = '/transition', fade = '/fade', ending = '/ending', title = '/title',
}

local director_def_id<const> = 'p3.director'
local story_director_fsm_id<const> = 'p3.director.fsm'

local director<const> = {}
director.__index = director
setmetatable(director, { __index = world_object })

function director:apply_effects(effects)
	for i = 1, #effects do
		local effect<const> = effects[i]
		self.session.stats[effect.stat] = self.session.stats[effect.stat] + effect.add
	end
end

local build_director_fsm<const> = function()
	local states<const> = {
		boot = {
			entering_state = function(self)
				self.last_combat_monster_imgid = nil
				self.skip_combat_fade_in = false
				self.skip_transition_fade = false
				clear_texts(self.texts)
				return '/run_node'
			end,
		},
		run_node = {
			entering_state = function(self)
				local node<const> = story[self.session.node_id]
				self:emit('story.node.enter', {
					node_id = self.session.node_id, bg = node.bg, label = node.label,
					last_combat_monster_imgid = self.last_combat_monster_imgid,
				})
				self.last_combat_monster_imgid = nil
				if node.kind == 'combat' then
					self.combat_director:start_combat(self.session.node_id, self.skip_combat_fade_in)
					self.skip_combat_fade_in = false
					return '/combat_wait'
				end
				return routes[node.kind]
			end,
		},
		combat_wait = {
			on = {
				['combat.end'] = {
					emitter = combat_director_definition_id,
					go = function(self, _state, event)
						self.pending_rewards = event.rewards
						return '/combat_return'
					end,
				},
			},
		},
	}

	states.ending = verdict.state
	transition_module.register_states(states)
	dialogue_module.register_states(states)

	fsm_library.register(story_director_fsm_id, {
		initial = 'boot',
		states = states,
	})
end
local register_director<const> = function()
	prefab.define({
		def_id = director_def_id,
		class = director,
		components = {
			timeline_component.new,
			fsm_component.factory({ story_director_fsm_id }),
		},
		defaults = {
			player_index = 1,
			page_index = 1,
			choice_index = 1,
			skip_combat_fade_in = false,
			skip_transition_fade = false,
		},
	})
end

return { definition_id = director_def_id, register = function()
	build_director_fsm()
	register_director()
end }
