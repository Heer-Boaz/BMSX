local kick<const> = require('game/kick')
local orders<const> = require('game/orders')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local flags<const> = require('rules/ball_flags')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local cues<const> = require('audio/field_cues')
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
	-- C20C: the runner's own button preserves the interrupted move.
	if self.command&0x30~=0x30 then return '/ready' end
	if self.duel.active_frame_work then self.duel:transition_to('/ready') end
	self.target,self.boost,self.primary_run,self.slide_threat=self.facing,0,false,0
	-- C294: a newly assigned joystick can skip the trap, not restore the move.
	if not self.control and match.teams[self.side].count>0 then
		controls.receive(match,self)
		if self.command&0x30~=0x30 then return '/ready' end
	end
	-- C2A0 samples the contact height once, before the next bounce.
	local height<const> = ball.z//65536
	self.action = height<=0x40 and kit.trap_low or (height<=0xc0 and kit.trap_mid or kit.trap_high)
	return '/trap'
end

-- A1FC..A2A4: the reversed pass takes precedence over pressure.
local pass<const> = function(self, match, x, y, stick, before)
	if stick ~= 15 and (before - self.target + 16) & 0xe0 == 128 then
		kick.backheel(match, self, x, y)
		return
	end
	relations.sweep(match, self, x, y)
	if (self.mark_dist ~ 0x80000000) < (0x40000 ~ 0x80000000) and
		-- DB06: the same team stat (+2B) also controls keeper catches.
		(self.captain or match.teams[self.side].catch > 8) then
		local mx<const>, my<const> = relations.mark_pose(self)
		local bearing<const> = geo.polar(mx - x, my - y)
		if (bearing - self.target + 32) & 0xc0 == 0 then
			self.state_machines:dispatch('chip')
			return
		end
	end
	kick.field_pass(match, self, x, y)
	self.state_machines:dispatch('pass_follow')
end

local lock_boot<const> = function(self)
	if stands.boot_lock then self:emit('crowd_boot_lock') end
	local ball<const> = self.scene.members.match.ball
	ball.flags = ball.flags | flags.stopped
end

local finish_kick<const> = function(self)
	if self.order_pad then orders.finish_kick(self) end
	return '/ready'
end

local register<const> = function()
	library.register('footwork', {
		initial = 'ready',
		on = { interrupted = '/ready', receive_ball = '/receiving' },
		states = {
			ready = {
				on = {
					first_touch = function(self, _, move)
						-- B1AC waits until contact, unlike the other volleys.
						if move ~= '/aerial/twisting_volley' then self:add_tag('playing_ball') end
						return move
					end,
					juggle = juggling.begin,
					pass_follow = '/kick/pass',
					shot_follow = '/kick/shot',
					running_follow = '/kick/running',
					backheel = '/kick/heel_windup',
					chip = '/kick/chip',
					pivot = '/pivot/regular',
					heel_turn = '/pivot/heel',
					look_back = '/look_back',
					catch_breath = '/catch_breath',
				},
			},
			receiving = { tags = {'first_touch'}, update = receive },
			juggling = juggling.state,
			aerial = aerial.state,
			trap = {
				update = function(self) self.timelines:advance('kick_pose') end,
				exiting_state = pose.clear,
				timelines = { kick_pose = { def = clips.trap, on_finished = function(self)
					-- 9ebe -> 2e252: the CPU starts a new run after the trap.
					if not self.control then self:reset_turn() end
					return '/ready'
				end } },
			},
			kick = {
				tags = {'playing_ball'},
				initial = 'shot',
				update = function(self) self.timelines:advance('kick_pose') end,
				exiting_state = function(self)
					self.order_pad,self.kick_order=nil,nil
					pose.clear(self)
					if self.face == 'skill' then self:reset_face() end
				end,
				states = {
					pass = {
						timelines = { kick_pose = { def = clips.pass, on_finished = finish_kick } },
					},
					running = {
						timelines = { kick_pose = { def = clips.running, on_finished = '/ready' } },
					},
					shot = {
						timelines = { kick_pose = { def = clips.shot, on_finished = finish_kick } },
					},
					chip = {
						entering_state = function(self)
							self.face = 'skill'
							sound.play(cues.super_tech)
							lock_boot(self)
							self.facing = self.target
							self.chip_offset = ((self.target + 64) & 128) == 0 and 4 or 0
							local dx<const>, dy<const> = geo.vector(self.target, 16)
							self.air_dx, self.air_dy = dx // 65536, dy // 65536
						end,
						timelines = { kick_pose = { def = clips.chip, on_finished = function()
							-- CB00 → A870: both sounds and the next field turn
							-- occur on landing, with no recovery strip.
							sound.play(cues.body_lands)
							sound.play(cues.fine_play)
							return '/ready'
						end } },
					},
					heel_windup = {
						entering_state = function(self)
							self.face = 'skill'
							lock_boot(self)
							self.heel_west = ((self.target + 64) & 128) ~= 0
						end,
						timelines = { kick_pose = {
							def = clips.backheel_windup, play_options = backheel_direction,
							on_finished = '/kick/heel_follow',
						} },
					},
					heel_follow = {
						entering_state = function(self)
							-- A91A reads the stick at contact, not at windup.
							local match<const> = self.scene.members.match
							if match.owner == self then
								local facing<const> = self.facing
								kick.field_pass(match, self, self.x, self.y)
								self.facing = facing
							end
							sound.play(cues.super_tech)
							sound.play(cues.fine_play)
						end,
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
					-- A818: a button interrupts the turn and the kick uses
					-- the incoming facing. A stick change alone keeps the turn.
					if self.command & 48 ~= 48 then
						self.facing = self.pivot_origin
						return '/ready'
					end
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

return { register = register, pass = pass }
