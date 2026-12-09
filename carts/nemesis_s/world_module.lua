local aem<const> = require('cartlib/aem')
local actioneffect_system<const> = require('cartlib/actioneffects/actioneffect_system')
local behaviour_tree_system<const> = require('cartlib/behaviour_tree/bt_system')
local overlap_2d_system<const> = require('cartlib/collision/overlap_2d_system')
local sprite_animation_system<const> = require('cartlib/component/sprite_animation_system')
local fsm_system<const> = require('cartlib/fsm/fsm_system')
local input_actioneffect_system<const> = require('cartlib/input/actioneffect/system')
local input_system<const> = require('cartlib/input/input_system')
local velocity_system<const> = require('cartlib/physics/velocity_system')
local timeline_system<const> = require('cartlib/timeline/timeline_system')
local sint_pop_flight_system<const> = require('enemies/sint_pop_flight_system')
local ballistic_movement_component<const> = require('cartlib/physics/ballistic_movement_component')
local fixed_point_velocity_component<const> = require('cartlib/physics/fixed_point_velocity_component')

-- Live fixed-point movers: enemies, enemy bullets and pickups; ballistic: sacks.
bss fixed_point_motions: fixed_point_motion[128]
bss ballistic_motions: ballistic_motion[16]
fixed_point_velocity_component.use_storage(fixed_point_motions, #fixed_point_motions)
ballistic_movement_component.use_storage(ballistic_motions, #ballistic_motions)

local gameplay_interval_vblanks<const> = 2

return {
	framebuffer_count = 1,
	gameplay_interval_vblanks = gameplay_interval_vblanks,
	frame_interval_vblanks = 1,
	gameplay_clock_rate = {
		numerator = 5,
		denominator = 12,
	},
	spaces = {
		'intro',
		'story',
		'title',
		'game_start',
		'main',
		'game_over',
		'end_demo',
	},
	-- Execution order. Groups ascend; within a group the listed order is final.
	ticks = {
		input_system.frame_tick,
		input_system.gameplay_tick,
		aem.tick,
		velocity_system.fixed_point_tick,
		behaviour_tree_system.tick,
		velocity_system.tick,
		input_actioneffect_system.gameplay_tick,
		input_actioneffect_system.frame_tick,
		fsm_system.gameplay_tick,
		fsm_system.frame_tick,
		sint_pop_flight_system.tick,
		actioneffect_system.tick,
		timeline_system.physical_gameplay_tick,
		timeline_system.physical_frame_tick,
		overlap_2d_system.tick,
		sprite_animation_system.tick,
		timeline_system.gameplay_tick,
		timeline_system.frame_tick,
	},
}
