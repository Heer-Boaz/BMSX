local rom<const> = require('bmsx/assets')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local sprite_component<const> = require('cartlib/component/sprite_component')
local sprite_object<const> = require('cartlib/sprite')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local stage_scroll_follower_component<const> = require('stage_scroll_follower_component')
require('constants')

local explosion<const> = {}
explosion.__index = explosion
setmetatable(explosion, { __index = sprite_object })

local small_frames<const> = {
	rom.image_small_explosion_1_addr,
	rom.image_small_explosion_2_addr,
	rom.image_small_explosion_3_addr,
	rom.image_small_explosion_4_addr,
}
local large_frames<const> = {
	rom.image_large_explosion_1_addr,
	rom.image_large_explosion_2_addr,
	rom.image_large_explosion_3_addr,
}

function explosion:finish()
	local pose_x<const>, pose_y<const> = self:get_global_position()
	local drop_definition_id<const> = self.drop_definition_id
	if drop_definition_id ~= nil then
		self.scene:spawn(drop_definition_id, {
			x = pose_x, y = pose_y,
			stage = self.stage,
		})
	end
	self:mark_for_disposal()
end

local register_variant<const> = function(definition_id, machine_id, frames, draw_z)
	fsm_library.register(machine_id, {
		initial = 'playing',
		states = {
			playing = {
				timelines = {
					animation = {
						target_path = { 'sprite_component' },
						def = {
							phase = 'presentation',
							frames = frames,
							frame_duration = explosion_frame_ms,
							playback_mode = 'once',
							apply = sprite_component.set_imgid,
						},
						on_finished = explosion.finish,
					},
				},
			},
		},
	})
	prefab.define({
		def_id = definition_id,
		class = explosion,
		components = {
			stage_scroll_follower_component.new,
			timeline_component.new,
			fsm_component.factory({ machine_id }),
		},
		defaults = {
			imgid = frames[1],
			order = draw_z,
		},
	})
end

function explosion.register()
	register_variant(
		ids_small_explosion_def,
		ids_small_explosion_fsm,
		small_frames,
		small_explosion_draw_z
	)
	register_variant(
		ids_large_explosion_def,
		ids_large_explosion_fsm,
		large_frames,
		large_explosion_draw_z
	)
end

return explosion
