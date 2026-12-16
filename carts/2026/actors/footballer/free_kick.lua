local views<const> = require('content/field_views')
local rules<const> = require('rules/restarts')
local restart_kind<const> = require('rules/restart_kind')
local geo<const> = require('game/geometry')
local set<const> = require('game/set_piece_actor')
local pass<const> = require('game/kick').pass_to
local random<const> = require('game/random').advance
local directions<const>: *u16 = require('rules/field_input').directions

-- 17e62 assigns the wall before 18148/1815c rejects individual marks.
local join_wall<const> = function(self)
	-- 18154 negates the packed X:Y. The nonzero Y borrows from X,
	-- so -1980 is inside the wall area but +1980 is outside.
	if self.aim_y<0x180 or self.aim_y>=0x1880 or self.aim_x< -0x1980 or self.aim_x>=0x1980 then
		self.place=1
		return '/available'
	end
	self.fx,self.fy=self.x<<16,self.y<<16
	self.mark_x,self.mark_y=self.aim_x,self.aim_y
	self.restart_heading=(self.assignment.base+128)&255
	return '/approach'
end

local hold_wall<const> = function(self)
	self:stand(((self.facing+16)&255)>>5)
end

local leave_wall<const> = function(self)
	local restart<const> = self.scene.members.match.set_piece
	if restart and restart.kind==restart_kind.foul and not self.scene.members.match:has_tag('lost_boot') then return end
	self.place,self.target=0,self.facing
	return '/available'
end

-- 17f78: preserve the fractional ball position. The sign starts when
-- everybody is ready or when the positioning allowance expires.
local wait_for_formation<const> = function(self)
	local match<const> = self.scene.members.match
	if self.formation_ticks>0 then
		for i=1,22 do
			local player<const> = match.players[i]
			if player~=self and not player.sent_off and
				(player.place==1 or player.place==2 or player.assignment and not player:has_tag('in_wall')) then
				self.formation_ticks=self.formation_ticks-1
				return
			end
		end
	end
	local ball<const>,restart<const> = match.ball,self.assignment
	ball.heading=restart.base
	ball.x=(restart.x<<16)|(ball.x&65535)
	ball.y=(restart.y<<16)|(ball.y&65535)
	ball.z=ball.z&65535
	ball.speed,ball.vz=0,0
	match.referee.state_machines:dispatch('free_kick_ready')
	match.state_machines:dispatch('free_kick_ready')
	return '/announcement'
end

local position<const> = function(self)
	local camera<const> = self.scene.members.match.tracking
	-- 17EEA: the high view tracks the taker only after the approach.
	camera.lock,camera.locked,camera.lens_target=self,true,views.free_kick
	local vx<const>,vy<const> = geo.vector(self.assignment.base,1)
	camera.offset_x,camera.offset_y=vx*0xa0//131072,vy*0x60//131072
	self:stand(((self.facing+16)&255)>>5)
	self.formation_ticks=rules.formation_turns
	return wait_for_formation(self)
end

local prepare_aim<const> = function(self)
	self.human_kick=self.control~=nil
	self.input_ticks_left=(self.human_kick and rules.human_turns or rules.cpu_turns)-1
end

local select_target<const> = function(self)
	if not rules.delivery_due(self) then return end
	local heading=self.assignment.base
	if self.human_kick then
		local direction<const> = directions[self.command&15]
		if direction<256 then heading=direction end
	else
		local match<const> = self.scene.members.match
		local rx<const>,ry<const> = geo.vector(random(match),1)
		local receiver<const> = set.pick(match,self.side,self.x+rx//32,self.y+ry//32,self)
		heading=geo.polar(receiver.x-self.x,receiver.y-self.y)
	end
	-- 18084/136e2 uses the same approach and turn as the first placement.
	self.target,self.restart_heading=heading,heading
	self.mark_x,self.mark_y=self.x,self.y
	return '/align_kick'
end

local strike<const> = function(self)
	local match<const>,restart<const> = self.scene.members.match,self.assignment
	local heading<const> = self.restart_heading
	local arc<const> = rules.long_kick.half_angle
	local kick<const> = ((heading-restart.base+arc)&255)<=2*arc and rules.long_kick or rules.short_kick
	local dx<const>,dy<const> = geo.vector(heading,kick.range)
	pass(match,self,math.max(-0x1980,math.min(0x1980,restart.x+dx//65536)),
		math.max(0x180,math.min(0x1880,restart.y+dy//65536)),kick.speed)
	match.referee.busy=false
	match.tracking.lens_target = views.play
	return set.strike(match,self)
end

return {
	join_wall=join_wall,
	wall={tags={'in_wall'},entering_state=hold_wall,update=leave_wall},
	formation={entering_state=position,update=wait_for_formation},
	announcement={on={aim_free_kick='/select_target'}},
	select_target={tags={'free_kick_delivery'},entering_state=prepare_aim,update=select_target},
	strike={entering_state=strike},
}
