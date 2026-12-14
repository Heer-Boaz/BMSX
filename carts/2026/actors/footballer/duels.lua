local field_kit<const> = require('content/footballer_poses')
local challenge<const> = require('actors/footballer/challenges')
local contact<const> = require('rules/contact')
local cues<const> = require('audio/field_cues')
local geo<const> = require('game/geometry')
local relations<const> = require('game/relations')
local reaction<const> = require('actors/footballer/hit_reactions')
local library<const> = require('cartlib/fsm/library')
local pose<const> = require('actors/footballer/contact_pose')
local grapple<const> = require('actors/footballer/grappling')
local sound<const> = require('game/sound')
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

local register<const> = function()
	local duration = 0
	local clip<const> = function(poses, publish, arc)
		local options<const> = pose.compile(poses, publish, arc)
		duration = math.max(duration, options.frame_count)
		return options
	end
	local challenges<const> = challenge.states(clip)
	challenges.standing_strike = {
		entering_state = function(self)
			self.strike_base = field_kit.standing_strike + (self.facing >> 5)
			self.pose_stride = 1
			if probe(self.scene.members.match, self, 256, contact.knock_back) then sound.play(cues.strike_connects) end
		end,
		update = pose.advance,
		timelines = {
			contact = {
				play_options = clip(moves.standing_strike, strike),
				on_finished = function(self)
					self.action, self.pose_stride = 0, 8
					return '/ready'
				end,
			},
		},
	}
	local flights<const> = {
		directional_leap = {
			timelines = { contact = { play_options = clip(moves.leap_directional, directional_leap, moves.leap_arc), on_finished = land } },
		},
	}
	for _, side in ipairs({'east', 'west'}) do
		local jump<const>, kick<const> = 'leap_' .. side, 'side_kick_' .. side
		flights[jump] = {
			timelines = { contact = { play_options = clip(moves[jump], leap, moves.leap_arc), on_finished = land } },
		}
		flights[kick] = {
			timelines = { contact = { play_options = clip(moves[kick], side_kick, moves.leap_arc), on_finished = land_side_kick } },
		}
	end
	local states<const> = {
		ready = {
			entering_state = function(self)
				self.kick_graphic, self.pair_graphic = 0, nil
			end,
			on = {
				standing_throw = grapple.take_hold,
				slide = '/challenge/slide',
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
		challenge = { on = { interrupted = '/ready' }, states = challenges },
		flight = { update = pose.advance, states = flights },
		grapple = { states = grapple.states(clip) },
		victim = { initial = 'pending', states = reaction.states(clip) },
	}
	library.register('duel', {
		initial = 'ready',
		timelines = { contact = pose.channel(duration) },
		states = states,
	})
end

-- Travel follows the original stick angle even if the fixed artwork
-- requires the player to face east or west.
local close_range_strike<const> = function(challenger,x,y)
	local opponent<const> = challenger.mark
	local relative_heading<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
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
end

local try_duel<const> = function(match,challenger,x,y,nibble)
	for i=1,10 do relations.scan(match,challenger,x,y) end -- bece publishes all ten before selecting a technique
	local mark_distance<const>,opponent<const> = challenger.mark_dist,challenger.mark
	if mark_distance<0x9000 then
		if grapple.try_throw(challenger,x) then return true end -- b490 falls through to bb24 on refusal
	elseif mark_distance<0xc4000 and nibble~=14 and nibble~=13 then
		local relative_heading<const> = (geo.polar(x-opponent.x,y-opponent.y)-opponent.facing+16)&0xe0
		if nibble~=15 then
			challenger.facing=(challenger.target+64)&128
			challenger.target=challenger.facing
			challenger.pursuing=false
			return challenger.state_machines:dispatch(relative_heading==128 and 'lunge' or 'side_kick')
		end
		-- Other mid-range holds have their own attack/victim programs.
		-- Only the neutral path at a474/a480 rejoins the standing strike.
		if relative_heading~=0 or (challenger.captain and
			(match.teams[challenger.side].duel_level>=8 or (match.tick+match.field_clock)&1~=0)) then return false end
	end
	-- bb24 is a committed four-pose strike even when nobody is in reach.
	challenger.facing=(challenger.target+64)&128;challenger.target=challenger.facing;challenger.pursuing=false
	return challenger.state_machines:dispatch('standing_strike')
end
return {register=register,try_duel=try_duel,close_range_strike=close_range_strike}
