local world<const> = require('cartlib/world/world')
local registry<const> = require('cartlib/registry')
local input_component<const> = require('cartlib/input/actioneffect/actioneffect_component')
local fixture<const> = require('tests/carts/pietious/fixture')

return {
	kind = 'integration',
	tests = {
		shared_seal_admission_and_retained_hud = function(t)
			local _director<const>, castle<const>, player<const> = fixture.start_game(t)
			local first<const> = castle.room.scene:spawn('seal', {
				id = 'probe.seal.first', space_id = 'main', visible = false,
				player_index = player.player_index, command = 'a1',
			})
			local second<const> = castle.room.scene:spawn('seal', {
				id = 'probe.seal.second', space_id = 'main', visible = false,
				player_index = player.player_index, command = 'b2',
			})
			t:at_boundary(world.request_mutation_boundary(), 120)
			local first_input<const> = first:get_component(input_component)
			local second_input<const> = second:get_component(input_component)
			assert(first.command == 'a1' and second.command == 'b2',
				'seal commands were not installed on their final owners')
			assert(first_input.program ~= nil and second_input.program ~= nil,
				'real seal input selectors did not bind during admission')
			assert(first_input.source_program == second_input.source_program
				and first_input.program.definition == second_input.program.definition
				and first_input.program.evaluate == second_input.program.evaluate,
				'real seals rebuilt their immutable input definition')
			assert(first_input.program.bindings ~= second_input.program.bindings
				and first_input.program.bindings[1].combo ~= second_input.program.bindings[1].combo,
				'real seals shared mutable keyboard progress')
			first:mark_for_disposal()
			second:mark_for_disposal()
			t:at_boundary(world.request_mutation_boundary(), 120)

			local hud<const> = registry:get('ui')
			assert(hud.player == player, 'the real HUD did not bind the final player')
			local health<const> = hud.timelines:get('ui.tl.health')
			local weapon<const> = hud.timelines:get('ui.tl.weapon')
			local health_program<const> = health.program
			local weapon_program<const> = weapon.program
			local health_playback<const> = hud.health_playback
			local weapon_playback<const> = hud.weapon_playback
			local health_params<const> = health_playback.params
			local weapon_params<const> = weapon_playback.params
			local original_health<const> = player.status.health
			local original_weapon<const> = player.status.weapon_level
			player.status.health = 20
			player:emit_health_changed()
			player.status.weapon_level = 12
			player:emit_weapon_changed()
			t:wait_ticks(2)
			assert(health.playing, 'the health animation completed before its interrupted-play probe')
			local displayed_health<const> = hud.hud_health_level
			player.status.health = 28
			player:emit_health_changed()
			assert(health_params.from == displayed_health,
				'restarting a real HUD animation did not use the displayed health')
			t:wait_until('independent real HUD meter completion', function()
				return not health.playing and not weapon.playing
			end, 180)
			assert(hud.hud_health_level == 28 and hud.hud_weapon_level == 12,
				'real HUD events did not complete their independent playback prefixes')
			assert(health.program == health_program and weapon.program == weapon_program
				and hud.health_playback == health_playback and hud.weapon_playback == weapon_playback
				and health_playback.params == health_params and weapon_playback.params == weapon_params,
				'real HUD playback rebuilt a program, options record or parameters')
			player.status.health = original_health
			player:emit_health_changed()
			player.status.weapon_level = original_weapon
			player:emit_weapon_changed()
		end,
	},
}
