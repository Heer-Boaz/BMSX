local presentation<const> = require('presentation')
local world<const> = require('cartlib/world/world')
local session_model<const> = require('session')
local combat_module<const> = require('combat')
local director_module<const> = require('director')
local surface_component<const> = require('cartlib/component/surface_component')
local rectangle_component<const> = require('cartlib/component/rectangle_component')
local overlay_component<const> = require('overlay_component')
local scene_library<const> = require('cartlib/world/scene_library')
local dialogue_scene<const> = require('scenes/dialogue')
local combat_scene<const> = require('scenes/combat')
local transition_scene<const> = require('scenes/transition')

local game<const> = {}

function game.register()
	presentation.register()
	combat_module.define_fsm()
	combat_module.register_director()
	director_module.register()
	dialogue_scene.register()
	combat_scene.register()
	transition_scene.register()
end

function game.new()
	world.clear()
	local dialogue<const> = scene_library.instantiate(dialogue_scene.id).members
	dialogue.skip.visual.box = dialogue.box.visual
	local combat_instance<const> = scene_library.instantiate(combat_scene.id)
	local combat<const> = combat_instance.members
	local transition<const> = scene_library.instantiate(transition_scene.id).members
	local background<const> = dialogue.background:get_component(surface_component)
	local text_main<const> = dialogue.main
	local text_choice<const> = dialogue.choice
	local text_prompt<const> = dialogue.prompt
	local choice_lines<const> = {}
	local transition_visual<const> = {
		calendar = transition.calendar.visual,
		overlay = transition.overlay:get_component(overlay_component),
		panels = { transition.upper:get_component(rectangle_component), transition.middle:get_component(rectangle_component), transition.lower:get_component(rectangle_component) },
		accent = transition.accent:get_component(rectangle_component),
	}
	local combat_director_instance<const> = combat_instance:spawn(combat_module.director_definition_id, {
		id = combat_module.director_definition_id,
		background = background,
		text_main = text_main,
		text_choice = text_choice,
		choice_lines = choice_lines,
		text_prompt = text_prompt,
		skip_hint = dialogue.skip,
		stage = {
			monster = combat.monster.sprite_component,
			maya_a = combat.maya_a.sprite_component,
			maya_b = combat.maya_b.sprite_component,
			effects = combat.effects.visual,
			all_out = combat.all_out:get_component(surface_component),
			all_out_portrait = combat.portrait.sprite_component,
			overlay = transition_visual.overlay,
			results = combat.results.visual,
		},
	})
	world.spawn(director_module.definition_id, {
		id = director_module.definition_id,
		session = session_model.new(),
		title_panel = dialogue.title.visual,
		verdict = dialogue.verdict.visual,
		dialogue_box = dialogue.box.visual,
		combat_director = combat_director_instance,
		background = background,
		text_main = text_main,
		text_choice = text_choice,
		choice_lines = choice_lines,
		text_prompt = text_prompt,
		skip_hint = dialogue.skip,
		transition_visual = transition_visual,
	})
end

return game
