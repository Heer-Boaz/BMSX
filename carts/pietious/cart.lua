module<entry>
local rom<const> = require('bmsx/assets')
local gx_display<const> = require('cartlib/gx/display')
local atlas<const> = require('cartlib/gx/atlas')
local apu<const> = require('cartlib/apu')
local vblank<const> = require('cartlib/gx/vblank')
atlas.trace_uploads = true
apu.trace_commands = true
gx_display.reset_256x192()
local input<const> = require('cartlib/input/input')
input.add_player(1)
input.push_context(1, 'pietious', {
	start = { 'Enter', 'AltRight' },
	confirm = { 'KeyX', 'Enter', 'AltRight', 'Space' },
	pause = { 'F2' },
	inventory = { 'F1', 'ShiftLeft', 'ShiftRight' },
}, {
	confirm = { 'a', 'start', 'touch' },
	inventory = { 'lb', 'rb' },
})
local world<const> = require('cartlib/world/world')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')
local gameplay_scene<const> = require('scenes/gameplay')
local session_model<const> = require('session')
local world_module<const> = require('world_module')
world.configure(world_module)
require('constants')
local boekfoe_module<const> = require('enemies/boekfoe')
local breakablewall_module<const> = require('enemies/breakablewall')
local cloud_module<const> = require('enemies/cloud')
local crossfoe_module<const> = require('enemies/crossfoe')
local disappearingwall_module<const> = require('enemies/disappearingwall')
local marspeinenaardappel_module<const> = require('enemies/marspeinenaardappel')
local mijterfoe_module<const> = require('enemies/mijterfoe')
local muziekfoe_module<const> = require('enemies/muziekfoe')
local nootfoe_module<const> = require('enemies/nootfoe')
local paperfoe_module<const> = require('enemies/paperfoe')
local stafffoe_module<const> = require('enemies/stafffoe')
local staffspawn_module<const> = require('enemies/staffspawn')
local vlokfoe_module<const> = require('enemies/vlokfoe')
local vlokspawner_module<const> = require('enemies/vlokspawner')
local zakfoe_module<const> = require('enemies/zakfoe')
local daemon_spawn_module<const> = require('boss/spawn_projectile')
local world1_daemon_tree_module<const> = require('boss/world1_daemon_tree')
local world1_daemon_module<const> = require('boss/world1_daemon')
local progression<const> = require('cartlib/progression')
local pietious_font<const> = require('pietious_font')
local player_module<const> = require('player/player')
local room_module<const> = require('room/room')
local draaideur_module<const> = require('draaideur')
local transition_module<const> = require('transition')
local shrine_module<const> = require('shrine')
local seal_module<const> = require('seal')
local lithograph_module<const> = require('lithograph/lithograph')
local lithograph_screen_module<const> = require('lithograph/screen')
local item_screen_module<const> = require('item_screen')
local ui_module<const> = require('ui')
local loot_drop_module<const> = require('loot_drop')
local world_item_module<const> = require('world/item')
local rock_module<const> = require('rock')
local pepernoot_projectile_module<const> = require('pepernoot_projectile')
local enemy_explosion_module<const> = require('enemies/explosion')
local elevator_module<const> = require('elevator/elevator')
local castle_module<const> = require('castle/castle')
local world_entrance_module<const> = require('world/entrance')
local daemon_cloud_module<const> = require('daemon_cloud')
local director_module<const> = require('director')
local end_demo_module<const> = require('end_demo')
local intro_module<const> = require('intro')
local narrative_screen_module<const> = require('narrative_screen')
local title_screen_module<const> = require('title_screen')
local castle_map<const> = require('castle/map')

local new_game_requested

local grant_debug_starting_loadout<const> = function(player, castle)
	player.status.inventory_items['keyworld1'] = true
	player.status.inventory_items['spyglass'] = true
	player.status.inventory_items['halo'] = true
	player.status.inventory_items['lamp'] = true
	player.status.inventory_items['schoentjes'] = true
	player.status.inventory_items['greenvase'] = true
	player.status.inventory_items['map_world1'] = true
	player.status.inventory_items['pepernoot'] = true
	player:equip_subweapon('pepernoot')
	player.status.weapon_level = hud_weapon_level
	player:emit_weapon_changed()
	progression.set(castle, 'debug.world1_stairs', true)
end

local request_new_game<const> = function()
	new_game_requested = true
end

local create_world<const> = function(director_boot_mode)
	new_game_requested = false
	world.clear()

	local session<const> = session_model.new(castle_module.castle.level.program, gameplay_scene.player_start_x, gameplay_scene.player_start_y, castle_module.castle.level.map.rooms)
	local gameplay<const> = scene_library.create(gameplay_scene.id)
	local castle<const> = gameplay:spawn('castle', {
		id = 'c',
		session = session,
	})
	local player<const> = gameplay:spawn_member('player', { castle = castle, status = session.player })
	castle.player = player
	grant_debug_starting_loadout(player, castle)
	castle:start_at_room(castle_map.start_room_number, director_boot_mode == 'room')

	world.spawn('intro', {
		id = 'intro',
		space_id = 'intro',
	})
	world.spawn('narrative_screen', {
		id = 'narrative',
		space_id = 'narrative',
	})
	world.spawn('end_demo', {
		id = 'end_demo',
		space_id = 'end_demo',
	})
	world.spawn('transition', {
		id = 'transition',
		space_id = 'transition',
	})
	world.spawn('shrine', {
		id = 'shrine',
		space_id = 'shrine',
	})
	world.spawn('lithograph_screen', {
		id = 'lithograph',
		space_id = 'lithograph',
	})
	world.spawn('item_screen', {
		id = 'item_screen',
		space_id = 'item',
		castle = castle,
		player = player,
	})
	local ui<const> = gameplay:spawn_member('hud', { player = player })
	world.spawn('title_screen', {
		id = 'title_screen',
		space_id = 'title',
	})
	local director<const> = world.spawn('director', {
		id = 'd',
		boot_mode = director_boot_mode,
		request_new_game = request_new_game,
		castle = castle,
		player = player,
		ui = ui,
	})
	player.director = director
end

function new_game()
	create_world('room')
end

local init<const> = function()
	pietious_font.register_fonts()
	presentation.register()

	player_module.define_player_fsm()
	boekfoe_module.register()
	breakablewall_module.register()
	cloud_module.register()
	crossfoe_module.register()
	disappearingwall_module.register()
	marspeinenaardappel_module.register()
	mijterfoe_module.register()
	muziekfoe_module.register()
	nootfoe_module.register()
	paperfoe_module.register()
	stafffoe_module.register()
	staffspawn_module.register()
	vlokfoe_module.register()
	vlokspawner_module.register()
	zakfoe_module.register()
	daemon_spawn_module.register()
	world1_daemon_tree_module.register()
	world1_daemon_module.define_world1_daemon_fsm()
	room_module.define_room_fsm()
	draaideur_module.define_draaideur_fsm()
	transition_module.define_transition_fsm()
	lithograph_screen_module.define_lithograph_screen_fsm()
	item_screen_module.define_item_screen_fsm()
	ui_module.define_ui_fsm()
	shrine_module.define_shrine_fsm()
	loot_drop_module.define_loot_drop_fsm()
	world_item_module.define_world_item_fsm()
	pepernoot_projectile_module.define_pepernoot_projectile_fsm()
	enemy_explosion_module.define_enemy_explosion_fsm()
	daemon_cloud_module.define_daemon_cloud_fsm()
	intro_module.define_intro_fsm()
	narrative_screen_module.define_narrative_screen_fsm()
	end_demo_module.define_end_demo_fsm()
	title_screen_module.define_title_screen_fsm()
	director_module.define_director_fsm()
	elevator_module.define_elevator_fsm()
	castle_module.define_castle_fsm()
	world_entrance_module.define_world_entrance_fsm()
	player_module.register_player_definition()
	elevator_module.register_elevator_definition()
	room_module.register_room_definition()
	draaideur_module.register_draaideur_definition()
	transition_module.register_transition_definition()
	shrine_module.register_shrine_definition()
	shrine_module.register_room_shrine_definition()
	seal_module.register_seal_definition()
	lithograph_module.register_lithograph_definition()
	lithograph_screen_module.register_lithograph_screen_definition()
	item_screen_module.register_item_screen_definition()
	ui_module.register_ui_definition()
	loot_drop_module.register_loot_drop_definition()
	world_item_module.register_world_item_definition()
	rock_module.register_rock_definition()
	pepernoot_projectile_module.register_pepernoot_projectile_definition()
	enemy_explosion_module.register_enemy_explosion_definition()
	world_entrance_module.register_world_entrance_definition()
	world1_daemon_module.register_world1_daemon_definition()
	daemon_cloud_module.register_daemon_cloud_definition()
	intro_module.register_intro_definition()
	narrative_screen_module.register_narrative_screen_definition()
	end_demo_module.register_end_demo_definition()
	title_screen_module.register_title_screen_definition()
	director_module.register_director_definition()
	gameplay_scene.register()
	castle_map.initialize()
	castle_module.register_castle_definition()
end

init()
atlas.load(rom.texture_gameplay)
atlas.load(rom.texture_font)
atlas.load(rom.texture_world1_daemon)
-- The cart entry owns cold boot. In-game restart requests are committed by
-- the loop after World update and enter gameplay directly.
create_world('intro')
world.start()
vblank.wait()

-- Pietious intentionally advances one gameplay tick across two display frames.
while true do
	world.update()
	if new_game_requested then
		new_game()
	end

	vblank.wait()
	world.render()
	vblank.wait()
end
