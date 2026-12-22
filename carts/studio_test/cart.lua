module<entry>
local rom<const> = require('data')
local atlas<const> = require('cartlib/gx/atlas')
local display<const> = require('cartlib/gx/display')
local vblank<const> = require('cartlib/gx/vblank')
local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local sprite_object<const> = require('cartlib/sprite')
local input_system<const> = require('cartlib/input/input_system')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local fsm_system<const> = require('cartlib/fsm/fsm_system')
local bt_system<const> = require('cartlib/behaviour_tree/bt_system')
local timeline_system<const> = require('cartlib/timeline/timeline_system')
local rectangle_component<const> = require('cartlib/component/rectangle_component')
local scene_library<const> = require('cartlib/world/scene_library')

-- This cartridge owns the live transport and authored sources used by generic
-- Studio integration tests. Specialized tests install their own source through
-- ordinary Save/Reboot; no normal game supplies their boot or asset contract.
struct studio_test_record
	value: word
end
rodata studio_test_data: studio_test_record = { value = 42 }

display.reset_256x192()
world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
	frame_interval_vblanks = 1, spaces = { 'main' }, ticks = {
		input_system.frame_tick,
		input_system.gameplay_tick,
		bt_system.tick,
		fsm_system.gameplay_tick,
		fsm_system.frame_tick,
		timeline_system.physical_gameplay_tick,
		timeline_system.physical_frame_tick,
		timeline_system.gameplay_tick,
		timeline_system.frame_tick,
	} })

prefab.define({ def_id = 'studio_test.actor', class = object_2d,
	x = 16, y = 24,
	defaults = { width = 64, height = 48, color = 0xff26a3bb },
	components = { function(owner) return rectangle_component.new(owner, owner) end } })
prefab.define({ def_id = 'studio_test.marker', class = sprite_object,
	defaults = { imgid = rom.image_studio_test_marker } })
local root_scene<const> = require('scenes/root')
root_scene.register()
require('scenes/space')
require('scenes/textured')
input.add_player(1)
input.push_context(1, 'studio_test', { textured = { 'KeyT' } }, {}, {}, 0, true)
local boolean_scene<const> = require('scenes/boolean')
boolean_scene.register()
local text_scene<const> = require('scenes/text')
text_scene.register()
local animated_scene<const> = require('scenes/animated')
animated_scene.register()
local artwork_scene<const> = require('scenes/artwork')
artwork_scene.register()
local string_scene<const> = require('scenes/strings')
string_scene.register()
local live_scene<const> = require('scenes/live')
live_scene.register()

-- Only the Studio audio inspector test starts this: a looping stereo sample, so
-- two voices read one payload. The player loads here, not at boot.
function studio_test_play_stereo()
	local player<const> = require('cartlib/audio/player')
	player.begin()
	player.start({ volume = 4096, rate = 65536, filter = 0, mask = 0 }, rom.audio_stereo_loop, false, 0)
	player.finish()
end

function new_game()
	world.clear()
	local scene<const> = scene_library.instantiate(root_scene.id)
	studio_test_actor = scene.members.first
	scene_library.instantiate(live_scene.id)
end

new_game()
-- The tiny font's atlas, once VRAM is configured.
atlas.load(rom.texture_tiny_font)
world.start()
-- The Studio evaluator compiles at runtime without link-time imports.
studio_test_world = world
studio_test_ready = true
studio_test_rendered_frames = 0
while true do
	world.update()
	-- T selects the independent model/render fixture; ordinary test boot stays unchanged.
	if input.is_action_just_pressed(1, clock.frame, 'textured') then
		world.clear()
		scene_library.instantiate('studio_test.textured')
	end
	vblank.wait()
	world.render()
	studio_test_rendered_frames = studio_test_rendered_frames + 1
end
