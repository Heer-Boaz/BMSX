local rom<const> = require('bmsx/assets')
local fsm_library<const> = require('cartlib/fsm/library')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local prefab<const> = require('cartlib/world/prefab')
local sprite_object<const> = require('cartlib/sprite')
local collision_storage<const> = require('collision_storage')
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
require('constants')

local elevator<const> = {}
elevator.__index = elevator
setmetatable(elevator, { __index = sprite_object })

function elevator:ctor()
	self.collider = self:get_component(collider_2d_component)
end

function elevator:update_motion()
	local player<const> = self.player
	local current_room_number<const> = self.castle.current_room_number
	local was_visible<const> = self.current_room_number == current_room_number
	local pose_x<const>, pose_y<const> = self:get_global_position()
	local previous_y<const> = pose_y
	local was_supported<const> = was_visible
		and player.on_vertical_elevator
		and player.vertical_elevator_id == self.id
	local target<const> = self.path[self.going_to]
	local vertical<const> = self.vertical_to_point[self.going_to]
	local x, y = pose_x, pose_y
	local delta_x = 0
	if x < target.x then x = x + 2; delta_x = 2 end
	if x > target.x then x = x - 2; delta_x = -2 end
	local delta_y
	local top_boundary<const> = room_hud_height + room_tile_size
	if vertical == 'down' then
		delta_y = 2
		y = y + 2
		if y > room_height then
			y = top_boundary
			self.current_room_number = target.room_number
		end
	else
		delta_y = -2
		y = y - 2
		if y < top_boundary then
			y = room_height - room_tile_size
			self.current_room_number = target.room_number
		end
	end
	self:set_global_position(x, y)
	if was_supported and (delta_x ~= 0 or delta_y ~= 0) then
		local rider_x<const>, rider_y<const> = player:get_global_position()
		player:set_global_position(rider_x + delta_x, rider_y + delta_y)
	end
	if was_visible and delta_y ~= 0 then
		player:resolve_overlap_with_elevator(self, previous_y)
	end
	if x == target.x and y == target.y
	and self.current_room_number == target.room_number then
		self.going_to = self.going_to == 1 and 2 or 1
	end
	local visible<const> = self.current_room_number == current_room_number
	self.sprite_component.visible = visible
	self.collider:set_enabled(visible)
	if visible then
		local rider_x<const>, rider_y<const> = player:get_global_position()
		local standing_on_top<const> = rider_y == y - player_height
			and player:has_feet_over_elevator_top(self, rider_x)
		if standing_on_top then
			player.next_vertical_elevator = true
			player.next_vertical_elevator_id = self.id
		end
		player:switch_room_from_position()
	end
end

local define_elevator_fsm<const> = function()
	fsm_library.register('elevator_platform', {
		initial = 'active',
		states = {
			active = {},
		},
	})
end

local register_elevator_definition<const> = function()
	prefab.define({
		def_id = 'elevator_platform',
		class = elevator,
		components = {
			collider_2d_component.factory_for_sprite({ geometry_pool = collision_storage.sprite, layer = collision_world_layer, mask = collision_player_layer }),
			fsm_component.factory({ 'elevator_platform' }),
		},
		defaults = {
			order = 21,
			imgid = rom.image_elevator_platform_addr,
			path = nil,
			vertical_to_point = nil,
			going_to = 1,
			current_room_number = 0,
		},
	})
end

return {
	elevator = elevator,
	define_elevator_fsm = define_elevator_fsm,
	register_elevator_definition = register_elevator_definition,
}
