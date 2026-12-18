local possession<const> = require('services/possession')
local pose<const> = require('actors/footballer/contact_pose')
local cues<const> = require('audio/field_cues')
local field_kit<const> = require('content/footballer_poses')
local relations<const> = require('game/relations')
local contact<const> = require('rules/contact')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local reaction<const> = require('actors/footballer/hit_reactions')
local geo<const> = require('game/geometry')
local moves<const> = require('content/contact_poses')
local s16<const> = require('game/words').signed16

-- a2a8, a722, a9d2, acbc: a close opponent changes the *boot* as
-- well as the pose. Use the proposed step before committing it.
-- A7A0 also starts CPU passes and shots with the stick released.
local pivot<const> = function(player, before, heel)
	player.pivot_origin = before
	if heel then
		player.turn_base = field_kit.heel_turn
		player.state_machines:dispatch('heel_turn')
	else
		player.turn_base = ((before - player.target) & 255) < 128 and field_kit.pivot_left or field_kit.pivot_right
		player.state_machines:dispatch('pivot')
	end
end

-- AC66 / BB92: only a moving carrier needs the first tick of warning.
-- At rest only the captain can lift the ball; there is no empty jump.
local evade<const> = function(match,player,standing)
	if player.facing&0x60~=0x40 then
		if (standing or player.slide_threat==60) and (match.field_clock+match.tick)&3==0
			and match.teams[player.side].evasion>match.teams[1-player.side].tackle then
			return player.state_machines:dispatch('lift_over_slide')
		end
		if not standing and player.captain then return player.state_machines:dispatch('jump_slide') end
	end
	return false
end

-- BB92 is also the waiting turn before the first juggling touch.
local stationary<const> = function(match,player)
	if player.has_ball then
		if player.slide_threat~=0 and player.captain and evade(match,player,true) then return true end
		match.ball.radius,match.ball.inner=0xe0,0x58
	elseif (player.mark_dist~0x80000000)<(0xc4000~0x80000000) and player.mark.has_ball then
		player.target=geo.polar(player.mark.x-player.x,player.mark.y-player.y)
		player:turn_toward(player.target)
		player:set_ready_stance()
	end
	player.carry_steps,player.slide_threat=0,0
	return false
end

local carry<const> = function(match,challenger,x,y,before)
	challenger.x,challenger.y=x,y
	local delta<const> = (before-challenger.target+16)&0xe0
	if (challenger.mark_dist~0x80000000)>=(0x40000~0x80000000) and delta>32 and delta<224 then
		-- a780/a7a0: the new stick octant is published immediately,
		-- but the dribble task has not returned during the pivot.
		challenger.carry_steps=challenger.carry_steps+1
		pivot(challenger,before,delta==128)
		return
	end
	if (challenger.mark_dist~0x80000000)<(0x40000~0x80000000) then
		local mx<const>,my<const> = relations.mark_pose(challenger)
		if (x>mx)~=(challenger.side==0) then goto normal end
		local aim<const> = geo.polar(mx-x,my-y)
		if (challenger.mark_dist~0x80000000)<(0x9000~0x80000000) then
			-- A9D2 shields the ball without advancing the running-shot counter.
			challenger.stride=0x1c1
			challenger.side_gait=challenger.side_gait+1
			if challenger.side_gait>=24 then challenger.side_gait=0 end
			challenger.overlay=(((aim-challenger.facing)&128)==0 and 0x191 or 0x1a9)+(challenger.side_gait&0x18)
			return
		end
		-- A722 counts this step even when the reverse angle also
		-- takes ACBC's normal step towards the running-shot threshold.
		challenger.carry_steps=challenger.carry_steps+1
		if ((aim-challenger.target+16)&0xe0)~=128 then
			match.ball.radius,match.ball.inner=12,8
			challenger.facing=aim;challenger.stride=((aim-challenger.target)&128)==0 and field_kit.shadow_forward or field_kit.shadow_backward
			return
		end
	end
	::normal::
	challenger.carry_steps=challenger.carry_steps+1
	match.ball.radius,match.ball.inner=0xe0,0x58
	if challenger.slide_threat~=0 and not evade(match,challenger,false) then
		challenger.slide_threat=challenger.slide_threat-1
		challenger.stride=field_kit.evade
	end
end

-- a494 / aa2c: the chaser continues his old step, then turns directly
-- towards the marked carrier. This new heading steers the *next* step.
local face_mark<const> = function(challenger,x,y)
	local h<const> = geo.polar(x-challenger.x,y-challenger.y)
	if ((h-challenger.target+32)&0xc0)~=128 then
		challenger.facing,challenger.target=h,h;challenger.stride=field_kit.ready
	elseif challenger.facing~=challenger.target then
		challenger.state_machines:dispatch('look_back')
	end
end

local shadow<const> = function(challenger,x,y)
	challenger.x,challenger.y=x,y
	if (challenger.mark_dist~0x80000000)>=(0x40000~0x80000000) or not challenger.mark.has_ball then return end
	local other<const> = challenger.mark
	if ((other.facing+16)~(challenger.facing+16))&0xe0==0 then return end
	face_mark(challenger,other.x,other.y)
end

-- B352 issues the first slide sample and moves the feet immediately.
local begin_slide<const> = function(self)
	sound.play(cues.slide)
	-- B376: warn the marked opponent before testing for actual contact.
	if self.mark~=self.scene.members.match.ball then self.mark.slide_threat=60 end
	self.z,self.facing=1,self.target
	self.pursuing = false
	self.state_machines:dispatch('leave_position')
	self.slide_speed=self.sweep and 124 or 94
end

local drift<const> = function(self, frame)
	self.action = frame
	local dx<const>,dy<const> = geo.vector(self.facing,self.slide_speed)
	self.x=s16(self.x+(dx >>> 17))
	self.y=s16(self.y+(dy >>> 17))
	-- CD6C–CD80: subtraction below zero ends the trail. The last
	-- positive step still raises spray, including during recovery.
	if self.sweep and self.slide_speed>0 then
		self.scene.members.match.field_effects:spray(self.x,self.y,self.facing)
	end
	self.slide_speed=math.max(0,self.slide_speed-4)
end

-- CD46 checks the previous sample, including the last one. Only the
-- carrier can lose possession, even if another player is closer.
local tackle<const> = function(self,match)
	local other<const> = match.owner
	if not other or not other.has_ball or other.side==self.side or other.is_goalkeeper or not relations.available(other) then return end
	local dx<const>,dy<const> = geo.vector(self.facing,64)
	if ((self.x+(dx >>> 17)-other.x+128)&65535)>=256 or ((self.y+(dy >>> 17)-other.y+128)&65535)>=256 then return end
	-- CD70 clears the whole D6 on underflow. The final ordinary
	-- contact still wins the ball, but no longer knocks the carrier down.
	local effect = contact.knockdown
	if self.sweep then effect=contact.keep_facing|contact.captain_sweep
	elseif self.slide_speed==0 then effect=contact.dispossessed end
	reaction.hit(other,self,effect)
	possession.claim(match,self)
	self.new_turn=true
	if stands.boot_lock then self:emit('crowd_boot_lock') end
end

local states<const> = function()
	return {
		slide = {
			entering_state = begin_slide,
			update = function(self)
				tackle(self, self.scene.members.match)
				self.timelines:advance('contact')
			end,
			timelines = {
				contact = {
					def = pose.definition(moves.slide, drift),
					on_finished = function(self)
						return self.has_ball and '/challenge/slide_rise' or '/challenge/slide_miss'
					end,
				},
			},
		},
		slide_miss = {
			update = pose.advance,
			timelines = { contact = { def = pose.definition(moves.slide_miss, drift), on_finished = '/challenge/slide_rise' } },
		},
		slide_rise = {
			update = pose.advance,
			timelines = {
				contact = {
					def = pose.definition(moves.slide_rise, drift),
					on_finished = function(self)
						-- B3B2: only a completed slide lowers the feet. A hit
						-- retains their height until field re-entry at 9DCE.
						self.z=0
						return '/ready'
					end,
				},
			},
		},
	}
end

return { stationary = stationary, pivot = pivot, carry = carry, shadow = shadow, face_mark = face_mark, states = states }
