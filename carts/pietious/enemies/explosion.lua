local rom<const> = require('bmsx/assets')
local fsm_library<const> = require('cartlib/fsm/library')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local prefab<const> = require('cartlib/world/prefab')
local sprite_object<const> = require('cartlib/sprite')
local timeline<const> = require('cartlib/timeline/timeline')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
require('constants')

local enemy_explosion<const> = {}
enemy_explosion.__index = enemy_explosion
setmetatable(enemy_explosion, { __index = sprite_object })

local explosion_frames<const> = timeline.build_frame_sequence({
	{ value = rom.image_explosion_2_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_3_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_1_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_2_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_3_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_1_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_2_addr, hold = enemy_explosion_pose_frames },
	{ value = rom.image_explosion_3_addr, hold = enemy_explosion_pose_frames },
})

local loot_spawn_sequence = 0
local explosion_timeline_id<const> = 'enemy_explosion.timeline.explosion'

local loot_value_for_type<const> = function(loot_type)
	if loot_type == 'life' then
		return enemy_loot_life_regen
	end
	if loot_type == 'ammo' then
		return enemy_loot_ammo_regen
	end
	error('pietious enemy_explosion invalid loot_type=' .. tostring(loot_type))
end

function enemy_explosion:sync_explosion_sprite(imgid)
	self.sprite_component:set_imgid(imgid)
	self.sprite_component.visible = true
end

function enemy_explosion:spawn_loot()
	local pose_x<const>, pose_y<const> = self:get_global_position()
	if self.loot_type == nil then
		return
	end

	loot_spawn_sequence = loot_spawn_sequence + 1
	local loot_id<const> = string.format('%s.loot.%d', self.id, loot_spawn_sequence)
	self.room.scene:spawn('loot_drop', {
		x = pose_x, y = pose_y,
		imgid = self.loot_type == 'life' and rom.image_item_health_addr or rom.image_ammo_addr,
		id = loot_id,
		room = self.room,
		player = self.player,
		loot_type = self.loot_type,
		loot_value = loot_value_for_type(self.loot_type),
	})
end

local define_enemy_explosion_fsm<const> = function()
	fsm_library.register('enemy_explosion', {
		timelines = {
			[explosion_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = explosion_frames,
					playback_mode = 'once',
					apply = enemy_explosion.sync_explosion_sprite,
				},
				autoplay = false,
				on_finished = function(self)
					self:spawn_loot()
					self:mark_for_disposal()
				end,
			},
		},
		initial = 'animating',
		listen = {
		},
		states = {
			animating = {
				entering_state = function(self)
					self.timelines:play(explosion_timeline_id, { rewind = true, snap_to_start = true })
				end,
			},
		},
	})
end

local register_enemy_explosion_definition<const> = function()
	prefab.define({
		def_id = 'enemy_explosion',
		class = enemy_explosion,
		components = { timeline_component.new, fsm_component.factory({ 'enemy_explosion' }) },
		defaults = {
			order = 114,
			imgid = rom.image_explosion_2_addr,
			loot_type = nil,
		},
	})
end

return {
	enemy_explosion = enemy_explosion,
	define_enemy_explosion_fsm = define_enemy_explosion_fsm,
	register_enemy_explosion_definition = register_enemy_explosion_definition,
}
