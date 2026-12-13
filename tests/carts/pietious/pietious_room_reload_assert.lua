local fixture<const> = require('tests/carts/pietious/fixture')
require('constants')

return {
	kind = 'integration',
	tests = {
		door_passage_follows_the_door = function(t)
			local _, castle<const>, player<const> = fixture.start_game(t)
			local room<const> = castle:load_room(107)
			castle:commit_room_switch({ from_room_number = 1, to_room_number = 107, direction = 'right' }, 0, 0, 0)
			local door<const> = room.draaideur_instances[1]
			for y = door.tile_y, door.tile_y + 2 do
				assert(room:has_collision_flags_at_tile(door.tile_x, y, collision_flags_wall))
			end
			local machine<const> = door.state_machines:get_machine('draaideur')
			local x<const>, y<const> = door:get_global_position()
			local start_x<const> = x + room_tile_unit
			player.facing = -1
			player.state_machines:transition_to('/walking_left')
			player:set_global_position(start_x, y)
			for i = 1, draaideur_push_steps - 1 do machine:update() end
			player:set_global_position(start_x, y + room_tile_size * 3)
			machine:update()
			player:set_global_position(start_x, y)
			for i = 1, draaideur_push_steps - 1 do machine:update() end
			assert(door.collision_enabled and player:has_tag('v.wl'))
			machine:update()
			assert(player:has_tag('v.sdp'))
			for y = door.tile_y, door.tile_y + 2 do
				assert(not room:has_collision_flags_at_tile(door.tile_x, y, collision_flags_wall))
			end
			player.left_wall_collision = true
			player:update_slowdoorpass()
			assert(player:get_global_position() == start_x)
			local movement<const> = player.state_machines:get_machine('player')
			for i = 2, draaideur_pass_steps - 1 do
				movement:update()
				assert(player.walk_frame == ((i // draaideur_walk_pose_steps) & 1))
			end
			assert(player:has_tag('v.sdp'))
			movement:update()
			assert(player:get_global_position() == start_x - (draaideur_pass_steps - 1) * draaideur_pass_dx)
			assert(player.walk_frame == 0 and player:has_tag('v.q'))
		end,
	},
}
