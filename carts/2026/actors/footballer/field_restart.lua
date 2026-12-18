local views<const> = require('content/field_views')
local formation_home<const> = require('game/formation').home
local discipline<const> = require('actors/footballer/discipline')
local rules<const> = require('rules/restarts')
local restart_kind<const> = require('rules/restart_kind')
local clips<const> = require('content/kick_poses')
local possession<const> = require('services/possession')
local set<const> = require('game/set_piece_actor')
local pose<const> = require('actors/footballer/pose')
local throw_in<const> = require('content/throw_in')
local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local pass<const> = require('game/kick').pass_to
local library<const> = require('cartlib/fsm/library')
local free_kick<const> = require('actors/footballer/free_kick')
local directions<const>: *u16 = require('rules/field_input').directions
rodata corner_facing: u8[] = {96,32,160,224}

local release_throw<const> = function(taker)
	local match<const> = taker.scene.members.match
	local ball<const> = match.ball
	local dx<const>,dy<const> = geo.vector(taker.facing,1)
	ball.parked=false
	taker:emit('ball_thrown')
	pass(match,taker,taker.x+(dx >>> 5),taker.y+(dy >>> 5),32)
	ball.flags=ball.flags|ball_flags.reentering
end

-- Reserve the player immediately for selection and contact tests. The
-- approach only starts when this field slot next receives its turn.
local assigned<const> = function(self)
	self.assignment=self.scene.members.match.set_piece
end

-- 17500 replaces the selected field task, including an ordinary challenge.
local appoint<const> = function(self)
	self.assignment=self.scene.members.match.set_piece
	self.state_machines:dispatch('interrupted')
	self.z,self.idle,self.overlay=0,0,0
end

local begin<const> = function(self)
	local match<const>,restart<const> = self.scene.members.match,self.assignment
	possession.claim(match,self)
	if restart.kind==restart_kind.foul then
		-- 17EAA: return towards the play lens while still following the offender.
		match.tracking.lens_target=views.play
		self.fx,self.fy=self.x<<16,self.y<<16
		local dx<const>,dy<const> = geo.vector(restart.base+128,0x80)
		self.mark_x,self.mark_y=restart.x+(dx >>> 16),restart.y+(dy >>> 16)
		self.restart_heading=restart.base
	else
		match.tracking.lock,match.tracking.locked=self,true
		self.fx=(self.x<<16)|(self.x<0 and 65535 or 0)
		self.fy=(self.y<<16)|(self.y<0 and 65535 or 0)
		self.action,self.kick_graphic,self.boost=0,0,0
		self.mark_x,self.mark_y=restart.x,restart.y
		self.restart_heading=restart.kind==restart_kind.throw_in and (restart.y>=0xe80 and 192 or 64) or corner_facing[restart.quadrant]
	end
	return '/approach'
end

-- 13738: retain the fractional run position for the throw. A completed
-- approach can consume its first turn towards the mark in the same slot.
local approach<const> = function(next_state)
	return function(self)
		local match<const> = self.scene.members.match
		-- 13650: a late defender stops where the whistle caught him.
		if not match.set_piece or not self:run_to_mark(self.mark_x,self.mark_y,self.walk*2) then
			return next_state
		end
	end
end

local face<const> = function(self)
	-- 136E6 → 13730: after play resumes only the final facing is applied.
	if not self.scene.members.match.set_piece then self.facing=self.restart_heading
	elseif self:face_restart(self.restart_heading) then return end
	local restart<const> = self.assignment
	if restart.taker~=self then return '/wall' end
	if restart.kind==restart_kind.foul then return '/formation' end
	return '/aim'
end

local turn_to_target<const> = function(self)
	if not self:face_restart(self.restart_heading) then return '/strike' end
end

local steer<const> = function(taker)
	local match<const>,heading<const> = taker.scene.members.match,taker.restart_heading
	local throwing<const> = taker.assignment.kind==restart_kind.throw_in
	if taker.human_kick then
		taker.facing=heading
		if throwing then
			local steer<const> = (taker.command>>2)&3
			if steer~=3 then taker.facing=(heading+(steer==2 and -32 or 32)*(heading==192 and -1 or 1))&255 end
		else
			local dir<const> = directions[taker.command&15]
			if dir<256 then
				local delta<const> = ((dir-heading+128)&255)-128
				if delta~=0 and delta~=-128 then taker.facing=(heading+(delta<0 and -16 or 15))&255 end
			end
		end
	elseif taker.input_ticks_left==(rules.cpu_turns >>> 1)-1 then
		if throwing then
			local dx<const>,dy<const> = geo.vector(heading+2*((rng(match)&63)-32),1)
			local receiver<const> = set.pick(match,taker.side,taker.x+(dx >>> 5),taker.y+(dy >>> 5),taker)
			local dir<const> = geo.polar(receiver.x-taker.x,receiver.y-taker.y)
			local delta<const> = ((dir-heading+128)&255)-128
			taker.facing=(heading+math.max(-32,math.min(32,delta)))&255
		else taker.facing=(heading+((rng(match)%3)-1)*16)&255 end
	end
	if throwing then throw_in.overhead(taker)
	else taker:stand(((taker.facing+16)&255)>>5) end
end

local place<const> = function(taker)
	local match<const>,restart<const> = taker.scene.members.match,taker.assignment
	local camera<const>,ball<const> = match.tracking,match.ball
	-- 17ACE: go high once the taker reaches the flag or touchline.
	camera.lens_target=views.set_piece
	camera.offset_y=taker.y>0xe80 and -40 or 0
	if restart.kind==restart_kind.throw_in then
		ball.x=(taker.x<<16)|(ball.x&65535);ball.y=(taker.y<<16)|(ball.y&65535);ball.z=(448<<16)|(ball.z&65535)
		taker.x,taker.y=taker.fx >>> 16,taker.fy >>> 16
		ball.parked=true
	else
		camera.offset_x=(restart.y>0xe80 and 88 or 128)*(restart.x>0 and -1 or 1)
		local dx<const>,dy<const> = geo.vector(taker.restart_heading,1)
		ball.x=((restart.x+(dx >>> 8))<<16)|(ball.x&65535);ball.y=((restart.y+(dy >>> 8))<<16)|(ball.y&65535)
		ball.z=ball.z&65535
	end
	ball.speed,ball.vz=0,0;taker.moving=false;taker.layer3=0
	taker.human_kick=match.teams[taker.side].count>0
	taker.input_ticks_left=(taker.human_kick and rules.human_turns or rules.cpu_turns)-1
	steer(taker)
end

local aim<const> = function(self)
	if rules.delivery_due(self) then
		return self.assignment.kind==restart_kind.throw_in and '/throw' or '/corner'
	end
	steer(self)
end

-- The whistle clears match.set_piece before the ball leaves the hands.
-- The player owns the delivery and keeps its playhead between throws.
local deliver_throw<const> = function(self)
	local timelines<const> = self.timelines
	if not timelines:get('throw_in') then
		timelines:register('throw_in',throw_in.delivery)
		self:on({event='release_throw',handler=release_throw})
	end
	set.whistle(self.scene.members.match)
	timelines:play('throw_in')
end

local throwing<const> = function(self)
	if self.timelines:advance('throw_in').ended then
		self.throw_strip=nil
		return '/recover'
	end
end

local corner<const> = function(taker)
	local match<const> = taker.scene.members.match
	local ball<const> = match.ball
	local dx<const>,dy<const> = geo.vector(taker.facing,1)
	pass(match,taker,(ball.x >>> 16)+(dx >>> 4),(ball.y >>> 16)+(dy >>> 4),48)
	return set.strike(match,taker)
end

local recover<const> = function(self)
	self:stand(((self.facing+16)&255)>>5)
	self.recovery_turns=30
end

local resume<const> = function(self)
	self.recovery_turns=self.recovery_turns-1
	if self.recovery_turns==0 then
		self.place, self.target = 0, self.facing
		self:reset_turn()
		self.state_machines:dispatch('leave_position')
		return '/available'
	end
end

local follow<const> = function(def)
	return {
		timelines = { kick_pose = { def = def, on_finished = '/recover' } },
		update = function(self) self.timelines:advance('kick_pose') end,
		exiting_state = pose.clear,
	}
end

-- 19444, 9D9E, 9E9E: the two teams take their kickoff places
-- immediately, then turn in eight-unit steps rather than snapping to face.
local lineup<const> = function(player)
	local match<const> = player.scene.members.match
	player.x,player.y=formation_home(match,player)
	player.z,player.draw_z,player.place=0,0,0
	player.moving,player.has_ball=false,false
	player.gait,player.side_gait=0,0
	player.target=geo.polar(-player.x,0xe80-player.y)
	player.state_machines:dispatch('interrupted')
end

local face_spot<const> = function(player)
	player:turn_toward(player.target)
	local settled<const> = player.side_gait==7
	player:set_ready_stance()
	player:publish_pose()
	if settled and player.facing==(player.target&0xf8) then
		player:reset_turn()
		return '/available'
	end
end

local register<const> = function()
	local approach_mark<const> = approach('/face')
	local align_kick<const> = approach('/turn_to_target')
	library.register('field_restart',{
		initial='available',
		on = { sent_off = '/dismissed' },
		states={
			available={
				entering_state=function(self) self.assignment=nil end,
				on = {
					penalty_lineup = '/lineup', take_restart = '/appointed', join_wall = '/wall_assigned',
					receive_card = '/card/summoned',
					join_protest = function(player, _, position)
						player.protest = position
						return '/card/joining'
					end,
				},
			},
			card = {
				entering_state = assigned,
				states = discipline.states,
				exiting_state = discipline.release,
			},
			dismissed = {
				entering_state = function(self)
					self.assignment, self.has_ball, self.sent_off = nil, false, true
				end,
			},
			lineup={entering_state=lineup,update=face_spot},
			appointed={entering_state=appoint,update=begin},
			wall_assigned={entering_state=appoint,update=free_kick.join_wall},
			approach={tags={'restart_run'},entering_state=approach_mark,update=approach_mark},
			face={entering_state=face,update=face},
			aim={entering_state=place,update=aim},
			throw={entering_state=deliver_throw,update=throwing},
			corner={entering_state=corner},
			wall=free_kick.wall,
			formation=free_kick.formation,
			announcement=free_kick.announcement,
			select_target=free_kick.select_target,
			align_kick={tags={'free_kick_delivery','restart_run'},entering_state=align_kick,update=align_kick},
			turn_to_target={tags={'free_kick_delivery'},entering_state=turn_to_target,update=turn_to_target},
			strike=free_kick.strike,
			follow = follow(clips.restart),
			lost_boot = follow(clips.lost_boot),
			recover={entering_state=recover,update=resume},
		},
	})
end

return {register=register}
