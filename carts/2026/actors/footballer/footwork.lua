local juggling<const> = require('actors/footballer/juggling')
local library<const> = require('cartlib/fsm/library')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local controls<const> = require('game/controls')
local aerial<const> = require('actors/footballer/aerial')
local pose<const> = require('actors/footballer/pose')
local clips<const> = require('content/kick_poses')
local kit<const> = require('content/footballer_poses')

-- The pivot faces the new heading immediately. The look-back keeps
-- drawing the previous octant while the feet follow the new command.
local pivot_pose<const> = function(self, offset)
	self.turn_graphic = self.turn_base + offset
end

local strip<const> = function(count, hold, final_hold)
	local sequence<const> = {}
	for index = 1, count do
		sequence[index] = { value = (index - 1) * 8, hold = index == count and final_hold or hold }
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.build_frame_sequence(sequence), apply = pivot_pose,
	}
end

-- BB68 / C998: four nine-tick drawings and a fifteen-tick finish.
local catch_breath<const> = strip(5, 9, 15)

local finish_turn<const> = function(self)
	self.turn_graphic = 0
end

local west<const>, east<const> = { params = 0 }, { params = 4 }
local backheel_direction<const> = function(self)
	return self.heel_west and west or east
end

-- C1E2: the ball reaches the feet before input and the next distance
-- ranking. A pass or shot uses this same turn instead of the trap pose.
local receive<const> = function(self)
	if not self.has_ball then return '/ready' end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	ball.speed,self.held_ticks,self.carry_steps=0,0,0
	if self.z~=0 then return '/ready' end
	ball.x,ball.y=(self.x<<16)|(ball.x&65535),(self.y<<16)|(ball.y&65535)
	if not self.control and match.teams[self.side].count>0 then controls.receive(match,self) end
	if self.command&0x30~=0x30 then return '/ready' end
	-- C2A0 samples the contact height once, before the next bounce.
	local height<const> = ball.z//65536
	self.target,self.boost,self.primary_run=self.facing,0,false -- 9DC4 / 9DDA
	self.action = height<=0x40 and kit.trap_low or (height<=0xc0 and kit.trap_mid or kit.trap_high)
	return '/kick/trap'
end

local register<const> = function()
	library.register('footwork', {
		initial = 'ready',
		on = { interrupted = '/ready', receive_ball = '/receiving' },
		states = {
			ready = {
				on = {
					first_touch = function(self, _, move)
						if move ~= '/aerial/twisting_volley' then self.facing = self.target end
						return move
					end,
					juggle = juggling.begin,
					pass_follow = '/kick/pass',
					shot_follow = '/kick/shot',
					running_follow = '/kick/running',
					heel_windup = '/kick/heel_windup',
					heel_follow = '/kick/heel_follow',
					pivot = '/pivot/regular',
					heel_turn = '/pivot/heel',
					look_back = '/look_back',
					catch_breath = '/catch_breath',
				},
			},
			receiving = { update = receive },
			juggling = juggling.state,
			aerial = aerial.state,
			kick = {
				initial = 'shot',
				update = function(self) self.timelines:advance('kick_pose') end,
				exiting_state = pose.clear,
				states = {
					trap = {
						timelines = { kick_pose = { def = clips.trap, on_finished = function(self)
							-- 9ebe -> 2e252: the CPU starts a new run after the trap.
							if not self.control then self:reset_turn() end
							return '/ready'
						end } },
					},
					pass = {
						timelines = { kick_pose = { def = clips.pass, on_finished = '/ready' } },
					},
					running = {
						timelines = { kick_pose = { def = clips.running, on_finished = '/ready' } },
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
						timelines = { kick_pose = { def = strip(2, 5, 5), on_finished = '/ready' } },
					},
					heel = {
						timelines = { kick_pose = { def = strip(5, 2, 2), on_finished = '/ready' } },
					},
				},
				update = function(self)
					if self.command & 48 ~= 48 then return '/ready' end
					local facing<const> = self.facing
					local x<const>, y<const> = self:step_for_input(self.command & 15)
					self.facing = facing
					if self.target ~= facing then return '/ready' end
					-- The terminal turn releases the slot without committing a step.
					if self.timelines:advance('kick_pose').playing then self.x, self.y = x, y end
				end,
				exiting_state = finish_turn,
			},
			catch_breath = {
				entering_state = function(self)
					self.turn_base = kit.catch_breath + (((self.facing + 16) & 255) >> 5)
				end,
				timelines = { kick_pose = { def = catch_breath, on_finished = '/ready' } },
				update = function(self)
					if self.control then
						if self.command & 63 ~= 63 then return '/ready' end
					elseif self.distance < 0x500 then return '/ready' end
					self.timelines:advance('kick_pose')
				end,
				exiting_state = finish_turn,
			},
			look_back = {
				entering_state = function(self)
					self.turn_base = kit.look_back + (((self.facing + 16) & 255) >> 5)
					self.facing, self.turn_command = self.target, self.command
				end,
				timelines = { kick_pose = { def = strip(5, 5, 5), on_finished = '/ready' } },
				update = function(self)
					-- aa92: unlike a pivot, changed input still moves the feet.
					self.x, self.y = self:step_for_input(self.command & 15)
					if self.command ~= self.turn_command then return '/ready' end
					self.timelines:advance('kick_pose')
				end,
				exiting_state = finish_turn,
			},
		},
	})
end

return { register = register }
