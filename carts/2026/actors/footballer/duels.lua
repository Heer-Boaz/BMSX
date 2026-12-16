local weight<const> = require('rules/highlights')
local ball_flags<const> = require('rules/ball_flags')
local assistance<const> = require('actors/footballer/assistance')
local field_kit<const> = require('content/footballer_poses')
local challenge<const> = require('actors/footballer/challenges')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local kick<const> = require('game/kick')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local reaction<const> = require('actors/footballer/hit_reactions')
local library<const> = require('cartlib/fsm/library')
local pose<const> = require('actors/footballer/contact_pose')
local grapple<const> = require('actors/footballer/grappling')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local s16<const> = require('game/words').signed16
local moves<const> = require('content/contact_poses')

-- 7622/76ca: first positive opponent record in the offset hit box.
-- Unlike 7692 (a slide) a victim does not have to be carrying the ball.
local probe<const> = function(match,challenger,reach,effect)
	local dx<const>,dy<const> = geo.vector(challenger.facing,reach)
	local x<const>,y<const> = challenger.x+dx//0x20000,challenger.y+dy//0x20000
	local opponent<const> = relations.opponent_at(match,challenger,x,y)
	if not opponent then return false end
	reaction.hit(opponent,challenger,effect)
	if effect==contact.knockdown then opponent.facing=challenger.facing;opponent.target=challenger.facing end -- b42e reverses 765c
	return true
end

local land<const> = function(self)
	sound.play(cues.body_lands)
	self.draw_z,self.shadowless=0,false
	return '/ready'
end

-- AAEE / AB9A: hold the original direction throughout the jump.
local jump_slide<const> = function(self)
	self.jump_stick = self.command & 15
	sound.play(cues.super_tech)
	if stands.boot_lock then self:emit('crowd_boot_lock') end
end

local jump_step<const> = function(self, frame)
	self.x, self.y = self:step_for_input(self.jump_stick)
	self.action = frame
end

local lift_step<const> = function(self, frame)
	jump_step(self, frame)
	-- ABEE–ABF4: only the body moves behind the ball, not the shadow.
	self.air_y = self.y - 16
	if self.has_ball then
		local ball<const> = self.scene.members.match.ball
		ball.x = (self.x << 16) | (ball.x & 65535)
		ball.y = (self.y << 16) | (ball.y & 65535)
		ball.z = (self.draw_z << 16) | (ball.z & 65535)
	end
end

local finish_evasion<const> = function(self)
	self.slide_threat, self.action = 0, 0
	local next_state<const> = land(self)
	sound.play(cues.fine_play)
	return next_state
end

local land_side_kick<const> = function(self)
	-- Only CA18 moves horizontally on the landing turn too.
	self.x=s16(self.x+self.leap_dx)
	return land(self)
end

local leap<const> = function(self, frame)
	self.shadowless = not frame.shadow
	self.kick_graphic = frame.pose
	self.x = s16(self.x + self.leap_dx)
	self.y = s16(self.y + self.leap_dy)
	probe(self.scene.members.match, self, 64, contact.knockdown)
end

local side_kick<const> = function(self, frame)
	self.shadowless = not frame.shadow
	self.kick_graphic = frame.pose
	self.x = s16(self.x + self.leap_dx)
	-- B6AE probes behind the boot: MOVEQ #$80 is signed.
	if probe(self.scene.members.match, self, -128, contact.knock_back) then sound.play(cues.grapple_impact) end
end

local directional_leap<const> = function(self, frame)
	leap(self, frame)
	self.kick_graphic = frame.pose + (((self.facing + 16) & 255) >> 5)
end

local strike<const> = function(self, offset)
	self.action = self.strike_base + offset
end

-- B2A6: unlike a first-touch volley, takeoff confers no ownership.
-- Once the stick has moved, BDFe continues through the rest of the jump.
local header_step<const> = function(self)
	if self.moving_jump or self.command&15~=15 then
		self.moving_jump=true
		self.x,self.y=self:step_for_ai()
	end
end

local header<const> = function(self, graphic)
	header_step(self)
	self.z=self.draw_z
	self.kick_graphic=(self:has_tag('playing_ball') and moves.header_contact or graphic)+(((self.facing+16)&255)>>5)
	if self.has_ball then
		local match<const> = self.scene.members.match
		self.target=kick.aim(self,match.tick+match.field_clock)
		self.facing=self.target
		kick.launch(match,self,self.target,36,0)
		if stands.boot_lock then self:emit('crowd_boot_lock') end
		self:add_tag('playing_ball')
	end
end

local register<const> = function()
	local challenges<const> = challenge.states()
	challenges.standing_strike = {
		entering_state = function(self)
			self.strike_base = field_kit.standing_strike + (self.facing >> 5)
			self.pose_stride = 1
			if probe(self.scene.members.match, self, 256, contact.knock_back) then sound.play(cues.strike_connects) end
		end,
		update = pose.advance,
		timelines = { contact = { def = pose.definition(moves.standing_strike, strike), on_finished = '/ready' } },
	}
	-- B980 probes only after the two wind-up poses have finished.
	challenges.trip = {
		update = pose.advance,
		timelines = { contact = {
			def = pose.definition(moves.trip),
			on_finished = function(self)
				probe(self.scene.members.match,self,64,contact.trip|contact.keep_facing)
				return '/challenge/trip_follow'
			end,
		} },
	}
	challenges.trip_follow = {
		update = pose.advance,
		timelines = { contact = { def = pose.definition(moves.trip_follow), on_finished = '/ready' } },
	}
	-- The ordinary jump remains vulnerable; only the lift is a committed flight.
	challenges.jump_slide = {
		entering_state = jump_slide,
		update = pose.advance,
		timelines = { contact = {
			def = pose.definition(moves.jump_slide, jump_step, moves.throw_arc),
			on_finished = finish_evasion,
		} },
	}
	-- B2A6 keeps the jumper vulnerable. B302 blocks a second touch,
	-- not an opponent's challenge, through the landing.
	challenges.header = {
		entering_state = function(self)
			self.scene.members.match.highlight=weight.shot
			self.moving_jump=false
		end,
		update = pose.advance,
		timelines = { contact = {
			def = pose.definition(moves.header, header, moves.throw_arc),
			on_finished = function(self)
				header_step(self)
				sound.play(cues.body_lands)
				self.z,self.draw_z=0,0
				self.kick_graphic=0
				return '/challenge/header_landing'
			end,
		} },
	}
	challenges.header_landing = {
		update = pose.advance,
		timelines = { contact = { def = pose.definition(moves.header_landing), on_finished = '/ready' } },
	}
	local flights<const> = {
		lift_over_slide = {
			entering_state = function(self)
				jump_slide(self)
				self.face = 'skill'
				local ball<const> = self.scene.members.match.ball
				ball.flags = ball.flags | ball_flags.stopped
				ball.radius, ball.inner = 1, 0
			end,
			exiting_state = function(self)
				self.air_y = nil
				self:reset_face()
				if self.has_ball then
					local ball<const> = self.scene.members.match.ball
					ball.flags = ball.flags & ~ball_flags.stopped
					ball.radius, ball.inner = 0xe0, 0x58
				end
			end,
			timelines = { contact = {
				def = pose.definition(moves.lift_over_slide, lift_step, moves.throw_arc),
				on_finished = finish_evasion,
			} },
		},
		directional_leap = {
			timelines = { contact = { def = pose.definition(moves.leap_directional, directional_leap, moves.leap_arc), on_finished = land } },
		},
	}
	for _, side in ipairs({'east', 'west'}) do
		local jump<const>, kick<const> = 'leap_' .. side, 'side_kick_' .. side
		flights[jump] = {
			timelines = { contact = { def = pose.definition(moves[jump], leap, moves.leap_arc), on_finished = land } },
		}
		flights[kick] = {
			timelines = { contact = { def = pose.definition(moves[kick], side_kick, moves.leap_arc), on_finished = land_side_kick } },
		}
	end
	local states<const> = {
		ready = {
			entering_state = function(self)
				self.kick_graphic, self.pair_graphic = 0, nil
			end,
			on = {
				contest_header = '/challenge/header',
				trip = '/challenge/trip',
				captain_strike = '/captain_strike',
				-- B352 tests captain status. Only D3CA forces the sweep.
				slide = function(self, _, special)
					self.sweep = special or not not self.captain
					return '/challenge/slide'
				end,
				jump_slide = '/challenge/jump_slide',
				lift_over_slide = '/flight/lift_over_slide',
				standing_strike = '/challenge/standing_strike',
				lunge = function(self) return self.facing == 0 and '/grapple/reach_east' or '/grapple/reach_west' end,
				side_kick = function(self)
					self.leap_dx = self.facing == 0 and 20 or -20
					return self.facing == 0 and '/flight/side_kick_east' or '/flight/side_kick_west'
				end,
				leap = function(self) return self.facing == 0 and '/flight/leap_east' or '/flight/leap_west' end,
				directional_leap = '/flight/directional_leap',
			},
		},
		-- BAE4 sets the sign bit: unlike BB24 this strike commits the player.
		captain_strike = {
			entering_state = function(self)
				self.strike_base = moves.captain_strike_base + (self.facing >> 6)
				self.pose_stride = 1
				if probe(self.scene.members.match,self,256,contact.bounce) then sound.play(cues.captain_hit) end
			end,
			exiting_state = function(self) self.action,self.pose_stride=0,8 end,
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.captain_strike,strike), on_finished = '/ready' } },
		},
		challenge = {
			tags = {'contest_ball'},
			on = { interrupted = '/ready' },
			exiting_state = function(self)
				self:remove_tag('playing_ball')
				self.draw_z=0
				self.action,self.pose_stride=0,8
			end,
			states = challenges,
		},
		flight = { update = pose.advance, states = flights },

		assist = assistance.states(),
		victim = {
			initial = 'pending',
			-- C674 clears the impact on field re-entry, before the next keeper challenge (12B60).
			exiting_state = function(self) self.hit_flags=0 end,
			states = reaction.states(),
		},
	}
	states.grapple = { states = grapple.states(states.ready.on) }
	library.register('duel', {
		initial = 'ready',
		states = states,
	})
end

-- Travel follows the original stick angle even if the fixed artwork
-- requires the player to face east or west.
-- A3A6: both controllers and the CPU use the proposed step's scan.
local tackle<const> = function(challenger,x,y)
	if (challenger.mark_dist~0x80000000)>=(0x14400~0x80000000) then
		challenger.state_machines:dispatch('slide')
		return false
	end
	local mx<const>,my<const>,facing<const> = relations.mark_pose(challenger)
	local relative_heading<const> = (geo.polar(x-mx,y-my)-facing+16)&0xe0
	local dx<const>,dy<const> = geo.vector(challenger.target,48)
	challenger.leap_dx,challenger.leap_dy=dx//0x20000,dy//0x20000
	challenger.pursuing=false
	if relative_heading==128 then
		challenger.facing=(challenger.target+64)&128
		challenger.target=challenger.facing
		challenger.state_machines:dispatch('leap')
	else
		challenger.state_machines:dispatch('directional_leap')
	end
	return true
end

local try_duel<const> = function(match,challenger,x,y,nibble)
	relations.sweep(match,challenger,x,y)
	local mark_distance<const>,opponent<const> = challenger.mark_dist,challenger.mark
	if (mark_distance~0x80000000)<(0x9000~0x80000000) then
		if grapple.try_throw(challenger,x) then return true end -- b490 falls through to bb24 on refusal
	elseif (mark_distance~0x80000000)<(0xc4000~0x80000000) and nibble~=14 and nibble~=13 then
		local relative_heading<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
		challenger.pursuing=false
		if nibble==15 and (relative_heading==32 or relative_heading==224) then
			challenger.facing=((geo.polar(opponent.x-x,opponent.y-y)+64)&192)-32&255
			challenger.target=challenger.facing
			return challenger.state_machines:dispatch('trip')
		end
		challenger.facing=(challenger.target+64)&128
		challenger.target=challenger.facing
		if nibble~=15 then
			return challenger.state_machines:dispatch(relative_heading==128 and 'lunge' or 'side_kick')
		end
		if relative_heading~=0 then
			if grapple.try_neutral(match,challenger,x,y,relative_heading) then return true end
		elseif challenger.captain and
			(match.teams[challenger.side].duel_level>=8 or (match.tick+match.field_clock)&1~=0) then
			return challenger.state_machines:dispatch('captain_strike')
		end
	end
	-- bb24 is a committed four-pose strike even when nobody is in reach.
	challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
	return challenger.state_machines:dispatch('standing_strike')
end
return {register=register,try_duel=try_duel,tackle=tackle}
