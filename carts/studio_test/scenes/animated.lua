local rom<const> = require('bmsx/assets')
local system_glyphs<const> = require('gpu/system_glyphs')
rodata idle_frames: word[] = { rom.image_studio_test_marker_addr, system_glyphs['A'] }
rodata alternate_frames: word[] = {
	system_glyphs['B'], system_glyphs['C'],
}
rodata hidden_frames: word[] = {
	system_glyphs['D'],
}
rodata sequence_frames: word[] = {
	system_glyphs['E'], system_glyphs['F'],
}
local scenes<const> = require('cartlib/world/scene_library')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local sprite<const> = require('cartlib/sprite')
local animation<const> = require('cartlib/component/sprite_animation_component')
local animated_scene<const> = {}
local actor<const> = {}
setmetatable(actor, { __index = sprite })

actor.primary_sprite_factory = animation.factory({
	animation = 'idle',
	animations = {
		idle = { frames = idle_frames, frame_count = #idle_frames, frame_duration_ms = 40 },
		alternate = { frames = alternate_frames, frame_count = #alternate_frames, frame_duration_ms = 40 },
	},
})

function actor.initialize(owner)
	sprite.initialize(owner)
	owner.health = 3
end

function animated_scene.register()
	prefab.define({ def_id = 'studio_test.animated', class = actor,
		components = { animation.factory({ frames = hidden_frames, frame_count = #hidden_frames, frame_duration_ms = 40, enabled = false }) } })
	prefab.define({ def_id = 'studio_test.sequence', class = object_2d,
		components = { animation.factory({ frames = sequence_frames, frame_count = #sequence_frames,
			frame_duration_ms = 40, color = 0xffbd7841 }) } })
	scenes.register('studio_test.animated', { objects = {
		{ member_id = 'actor', definition_id = 'studio_test.animated', x = 32, y = 48,
			options = { animation = 'idle' } },
		{ member_id = 'alternate', definition_id = 'studio_test.animated', x = 96, y = 48,
			options = { animation = 'alternate' } },
		{ member_id = 'sequence', definition_id = 'studio_test.sequence', x = 64, y = 96 },
	} })
end

return animated_scene
