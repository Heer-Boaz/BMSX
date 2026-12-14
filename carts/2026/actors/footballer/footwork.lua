local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local aerial<const> = require('actors/footballer/aerial')
local pose<const> = require('actors/footballer/pose')
local clips<const> = require('content/kick_poses')
local kit<const> = require('content/footballer_poses')

-- The pivot faces the new heading immediately. The look-back keeps
-- drawing the previous octant while the feet follow the new command.
local pivot_pose<const> = function(self, frame, hold)
	self.turn_graphic = self.turn_base + 8 * (frame // hold)
end

local finish_turn<const> = function(self)
	self.turn_graphic = 0
end

local register<const> = function()
	library.register('footwork', {
		initial = 'ready',
		on = { interrupted = '/ready' },
		timelines = {
			kick_pose = { autoplay = false, def = pose.transport },
			turn = {
				autoplay = false,
				def = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(25), apply = pivot_pose },
			},
		},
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
						timelines = { kick_pose = { play_options = clips.pass, on_finished = '/ready' } },
					},
					shot = {
						timelines = { kick_pose = { play_options = clips.shot, on_finished = '/ready' } },
					},
					heel_windup = {
						entering_state = function(self)
							self.heel_west = ((self.target + 64) & 128) ~= 0
							self.timelines:play('kick_pose', self.heel_west and clips.backheel_west or clips.backheel_east)
						end,
						timelines = { kick_pose = { autoplay = false, on_finished = '/ready' } },
					},
					heel_follow = {
						entering_state = function(self)
							self.timelines:play('kick_pose', self.heel_west and clips.backheel_west_follow or clips.backheel_east_follow)
						end,
						timelines = { kick_pose = { autoplay = false, on_finished = '/ready' } },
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
						timelines = { turn = { play_options = { frame_count = 10, params = 5 }, on_finished = '/ready' } },
					},
					heel = {
						timelines = { turn = { play_options = { frame_count = 10, params = 2 }, on_finished = '/ready' } },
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
				timelines = { turn = { play_options = { params = 5 }, on_finished = '/ready' } },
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
