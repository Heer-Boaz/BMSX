local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local aerial<const> = require('actors/footballer/aerial')
local pose<const> = require('actors/footballer/pose')
local clips<const> = require('content/kick_poses')
local kit<const> = require('content/footballer_poses')

-- The pivot faces the new heading immediately. The look-back keeps
-- drawing the previous octant while the feet follow the new command.
local pivot_pose<const> = function(self, offset)
	self.turn_graphic = self.turn_base + offset
end

local turn<const> = function(count, hold)
	local sequence<const> = {}
	for index = 1, count do
		sequence[index] = { value = (index - 1) * 8, hold = hold }
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.build_frame_sequence(sequence), apply = pivot_pose,
	}
end

local finish_turn<const> = function(self)
	self.turn_graphic = 0
end

local west<const>, east<const> = { params = 0 }, { params = 4 }
local backheel_direction<const> = function(self)
	return self.heel_west and west or east
end

local register<const> = function()
	library.register('footwork', {
		initial = 'ready',
		on = { interrupted = '/ready' },
		states = {
			ready = {
				on = {
					first_touch = function(self, _, move)
						if move ~= '/aerial/twisting_volley' then self.facing = self.target end
						return move
					end,
					pass_follow = '/kick/pass',
					shot_follow = '/kick/shot',
					heel_windup = '/kick/heel_windup',
					heel_follow = '/kick/heel_follow',
					pivot = '/pivot/regular',
					heel_turn = '/pivot/heel',
					look_back = '/look_back',
				},
			},
			aerial = aerial.state,
			kick = {
				initial = 'shot',
				update = function(self) self.timelines:advance('kick_pose') end,
				exiting_state = pose.clear,
				states = {
					pass = {
						timelines = { kick_pose = { def = clips.pass, on_finished = '/ready' } },
					},
					shot = {
						timelines = { kick_pose = { def = clips.shot, on_finished = '/ready' } },
					},
					heel_windup = {
						entering_state = function(self)
							self.heel_west = ((self.target + 64) & 128) ~= 0
						end,
						timelines = { kick_pose = {
							def = clips.backheel_windup, play_options = backheel_direction,
							on_finished = '/ready',
						} },
					},
					heel_follow = {
						timelines = { kick_pose = {
							def = clips.backheel_follow, play_options = backheel_direction,
							on_finished = '/ready',
						} },
					},
				},
			},
			pivot = {
				initial = 'regular',
				entering_state = function(self)
					self.facing = self.target
					self.turn_base = self.turn_base + (((self.facing + 16) & 255) >> 5)
				end,
				states = {
					regular = {
						timelines = { turn = { def = turn(2, 5), on_finished = '/ready' } },
					},
					heel = {
						timelines = { turn = { def = turn(5, 2), on_finished = '/ready' } },
					},
				},
				update = function(self)
					if self.command & 48 ~= 48 then return '/ready' end
					local facing<const> = self.facing
					local x<const>, y<const> = self:step_for_input(self.command & 15)
					self.facing = facing
					if self.target ~= facing then return '/ready' end
					-- The terminal turn releases the slot without committing a step.
					if self.timelines:advance('turn').playing then self.x, self.y = x, y end
				end,
				exiting_state = finish_turn,
			},
			look_back = {
				entering_state = function(self)
					self.turn_base = kit.look_back + (((self.facing + 16) & 255) >> 5)
					self.facing, self.turn_command = self.target, self.command
				end,
				timelines = { turn = { def = turn(5, 5), on_finished = '/ready' } },
				update = function(self)
					-- aa92: unlike a pivot, changed input still moves the feet.
					self.x, self.y = self:step_for_input(self.command & 15)
					if self.command ~= self.turn_command then return '/ready' end
					self.timelines:advance('turn')
				end,
				exiting_state = finish_turn,
			},
		},
	})
end

return { register = register }
