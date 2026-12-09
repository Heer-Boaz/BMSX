local aem<const> = require('cartlib/aem')
local bt_system<const> = require('cartlib/behaviour_tree/bt_system')
local elevator_system<const> = require('elevator/system')
local fsm_system<const> = require('cartlib/fsm/fsm_system')
local input_actioneffect_system<const> = require('cartlib/input/actioneffect/system')
local input_system<const> = require('cartlib/input/input_system')
local overlap_2d_system<const> = require('cartlib/collision/overlap_2d_system')
local screen_boundary_capture_system<const> = require('cartlib/physics/screen_boundary_capture_system')
local screen_boundary_system<const> = require('cartlib/physics/screen_boundary_system')
local sprite_animation_system<const> = require('cartlib/component/sprite_animation_system')
local velocity_system<const> = require('cartlib/physics/velocity_system')
local tile_collision_system<const> = require('cartlib/collision/tile_collision_system')
local timeline_system<const> = require('cartlib/timeline/timeline_system')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')

-- Live fixed-point movers: the room's mijter foes.
bss fixed_point_motions: fixed_point_motion[32]
fixed_point_velocity_component.use_storage(fixed_point_motions, #fixed_point_motions)

local tick_interval_vblanks<const> = 2

return {
	framebuffer_count = 2,
	gameplay_interval_vblanks = tick_interval_vblanks,
	frame_interval_vblanks = tick_interval_vblanks,
	spaces = {
		'main',
		'intro',
		'narrative',
		'end_demo',
		'title',
		'transition',
		'shrine',
		'lithograph',
		'item',
		'ui',
	},
	-- Execution order. Groups ascend; within a group the listed order is final.
	ticks = {
		input_system.frame_tick,
		input_system.gameplay_tick,
		aem.tick,
		screen_boundary_capture_system.tick,
		velocity_system.fixed_point_tick,
		bt_system.tick,
		velocity_system.tick,
		input_actioneffect_system.gameplay_tick,
		input_actioneffect_system.frame_tick,
		fsm_system.gameplay_tick,
		fsm_system.frame_tick,
		elevator_system.tick,
		timeline_system.physical_gameplay_tick,
		timeline_system.physical_frame_tick,
		screen_boundary_system.tick,
		overlap_2d_system.tick,
		tile_collision_system.tick,
		sprite_animation_system.tick,
		timeline_system.gameplay_tick,
		timeline_system.frame_tick,
	},
}
