local registry<const> = require('cartlib/registry')
local assets<const> = require('bmsx/assets')
local world<const> = require('cartlib/world/world')
local aem<const> = require('cartlib/aem')
local world_source<const> = assets.audio_music_world
local seal_stinger_source<const> = assets.audio_music_seal_1
local world_room_music<const> = {
	world_number = 1,
	has_active_seal = false,
	daemon_fight_active = false,
	suppress_room_music = false,
}
local seal_room_music<const> = {
	world_number = 1,
	has_active_seal = true,
	daemon_fight_active = false,
	suppress_room_music = false,
}
local fixture<const> = require('tests/carts/pietious/fixture')

return {
	kind = 'integration',
	tests = {
		room_music_transition = function(t)
			local director<const> = fixture.start_game(t)
			director:emit('lithograph_exit_done', world_room_music)
			t:wait_until('world music', function() return aem.current('music', world_source) ~= nil end, 500)
			local targets<const> = { {seal_room_music, seal_stinger_source}, {world_room_music, world_source} }
			local previous_source = world_source
			for index = 1, #targets do
				local target<const> = targets[index]
				director:emit('room.enter', target[1])
				assert(aem.current('music', previous_source) ~= nil, 'room change cut off current music before fade')
				local transition_ticks = 0
				t:wait_until('physical room-music fade', function()
					if aem.current('music', target[2]) ~= nil then return true end
					transition_ticks = transition_ticks + 1
					return false
				end, 500)
				assert(transition_ticks > 20, 'room music changed before physical fade completed')
				previous_source = target[2]
			end
			director:emit('world_leave_transition_start')
			assert(aem.current('music', world_source) ~= nil, 'world-leave music did not enter physical fade')
			director:emit('world_emerge_start')
			assert(aem.current('music', world_source) ~= nil, 'world emergence cut off in-flight fade')

		end,
	},
}
