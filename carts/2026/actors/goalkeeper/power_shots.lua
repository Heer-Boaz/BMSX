local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local animation<const> = require('actors/goalkeeper/animation')
local ball_flags<const> = require('rules/ball_flags')
local kit<const> = require('content/goalkeeper_poses')
local cues<const> = require('audio/field_cues')
local camera<const> = require('video/camera')
local geo<const> = require('game/geometry')
local random<const> = require('game/random')
local sound<const> = require('game/sound')
local claim<const> = require('services/possession').claim
local move<const> = require('actors/goalkeeper/movement').step
local award<const> = require('game/score').award
local strips<const> = require('content/goalkeeper_actions')

-- 7AAA posts contact after the keeper's slot. The ball finishes its step
-- before the next field turn decides whether this is a parry or a goal.
local resolve<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local hyper<const> = ball.flags&ball_flags.hyper~=0
	local crush=hyper
	if not hyper and self.y>=0xb80 and self.y<=0x1080 then
		crush=not random.succeeds(match,match.teams[self.side].catch)
	end
	if not crush then
		-- 11052 returns an ordinary loose ball, not keeper possession.
		ball.flags=ball.flags&0xfeff
		claim(match,self)
		ball:drop(match.owner,self)
		ball.heading=(ball.heading&0xff00)|((match.field_clock+match.tick+128)&255)
		ball.speed=ball.speed>>1
		-- 11086: EXT.W leaves the upper half zero before LSL.L.
		-- A negative byte therefore gives the higher of the two arcs.
		local lift<const> = ((random.advance(match)&255)~128)-128
		ball.vz=0x180000+((lift&65535)<<4)
		sound.play(cues.keeper_parry)
		return '/power/parry'
	end
	match.score.powered=true
	match.impact=self
	match.flow:transition_to('/keeper_impact')
	ball.parked=true
	match.tracking.lock,match.tracking.locked=self,true
	return hyper and '/power/carried' or '/power/pushed'
end

local finish_goal<const> = function(self,aftermath)
	local match<const> = self.scene.members.match
	match.impact=nil
	match.tracking.lock,match.tracking.locked=nil,false
	award(match,match.field_clock+match.tick)
	return aftermath
end

local compression<const> = strips.compression
local compress<const> = function(self,elapsed)
	local remaining<const> = compression.turns-elapsed
	self.graphic=self.base
	self.layer2=self.base+1+((remaining>>2)%3)
	self.plain=2
	self.squeeze,self.dust=compression.rate*elapsed,remaining+256
end

-- 12EC2: the compression strip starts with the step that crosses 1900.
-- Travel to the line does not spend any of the compression turns.
local push<const> = function(self)
	move(self,self.vx,self.vy)
	if math.abs(self.x)>=0x1900 then
		self.vx=self.vx-(self.vx >>> 4)
		return '/power/flattened'
	end
	compress(self,0)
end

local pushed<const> = function(self)
	self.z,self.fz,self.draw_z=0,0,0 -- 12EF2 also grounds a keeper hit mid-save.
	self.base=self.side==1 and kit.flattened_west_goal or kit.flattened_east_goal
	self.vx,self.vy=geo.vector(self.side==1 and 128 or 0,32)
	sound.play(cues.keeper_crushed)
	return push(self)
end

local slow_down<const> = function(self)
	local playback<const> = self.timelines:advance('handling')
	if playback.ended then return end
	move(self,self.vx,self.vy)
	self.vx=self.vx-(self.vx >>> 4)
end

local crushed<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	ball.x=(self.x<<16)|(ball.x&65535)
	ball.y=(self.y<<16)|(ball.y&65535)
	ball.z=ball.z&65535
	ball.flags=(ball.flags & ball_flags.clear_power) | ball_flags.keeper_impact
	ball.speed,ball.parked=16,false
	self.squeeze,self.dust=nil,nil
	self.graphic,self.layer2=self.base+4,self.base+5
	return finish_goal(self,'/power/dust')
end

-- Keep the torn kit until the keeper leaves the camera. The projected
-- size controls when the dust disappears, independently of the score call.
local dust<const> = function(self)
	if not self.visible then
		self.dust3=nil
		self.layer2,self.layer3,self.plain=0,0,0
		return self.scene.members.match.restart.keeper==self and '/conceding/appointed' or '/spectator'
	end
	-- The plume grows from its last displayed size, not elapsed time:
	-- a zoomed-out turn can hide it without advancing the expansion.
	local size<const> = self.dust3==nil and 256 or self.dust3+4
	local zoom<const> = math.min(255,((256-math.min(256,(self.scale+1023) >>> 10))*size)>>8)
	if zoom<192 then
		self.layer3=self.graphic-3+((size>>4)%3)
		self.plain,self.dust3=6,size
	else self.layer3=0 end
end

local carry_step<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	-- 12D84–12DC8: only a drawn spray yields a field turn. Outside
	-- the viewport the keeper continues through the remaining spray poses.
	repeat
		if math.abs(self.x)>=0x1d80 then return '/power/rebound' end
		self.carry_age=self.carry_age+1
		if self.carry_age>=5 then
			self.vz=math.max(-0x800000,self.vz-0x4000)
			self.fz=self.fz+self.vz
			if self.fz >>> 16==0 then self.vz=0 end
		end
		move(self,self.vx,self.vy)
		-- 12D4E precedes the visibility check, including skipped spray poses.
		match.net:carry(ball,self.x)
		self.z=self.fz >>> 16
		self.draw_z=self.z
		if self.carry_age<=5 or self.carry_age>16 then break end
		camera.publish_actor(match,self)
	until self.visible
	self.graphic=self.base+(self.carry_age>5 and 1 or 0)
	self.layer2,self.plain=self.graphic+7,2
	local spray<const> = self.carry_age-5
	self.layer3=spray>0 and spray<=11 and self.base+4+(spray>>2) or 0
end

local carried<const> = function(self)
	local ball<const> = self.scene.members.match.ball
	self.base=kit.carried_by_hyper_shot+(((ball.heading+64)&128)==0 and 9 or 0)
	local speed<const> = ball.speed>>1
	self.vx,self.vy=geo.vector(ball.heading,speed+(speed>>1))
	self.vz,self.fz,self.carry_age=0x100000,self.z<<16,0
	carry_step(self)
end

local rebound_step<const> = function(self)
	local match<const> = self.scene.members.match
	self.vz=math.max(-0x800000,self.vz-0x2c000)
	self.fz=self.fz+self.vz
	if self.fz<0 then self.fz=self.fz&65535 end
	move(self,self.vx,0)
	self.z=self.fz >>> 16
	self.draw_z=self.z
	local tick<const> = match.field_clock+match.tick
	match.ball:advance(tick)
	match.ball:animate(match,tick)
end

local rebound<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	match.field_effects:shake_net(self)
	self.x=self.side==1 and -0x1d80 or 0x1d80
	self.fx=(self.x<<16)|(self.fx&65535)
	ball.flags=(ball.flags & ball_flags.clear_power) | ball_flags.keeper_impact
	ball.heading=self.facing
	ball:reflect_x() -- 12DFC / 85F4: reflect only the low byte.
	ball.parked=false
	ball.x=(self.x<<16)|(ball.x&65535)
	ball.y=(self.y<<16)|(ball.y&65535)
	ball.z=(self.z<<16)|(ball.z&65535)
	self.vx,self.vz=self.side==1 and 0x200000 or -0x200000,0x400000
	self.layer2,self.layer3,self.plain=0,0,0
	self.graphic=self.base+2
	rebound_step(self)
end

local states<const> = function()
	return {
		pending={update=resolve},
		stripped={on={conceded='no_op'}},
		dust={
			tags={'torn_kit'},
			on={conceded='no_op'},
			entering_state=function(self) self.dust3=nil end,
			update=dust,
		},
		parry={
			on={goal='/spectator'},
			update=animation.advance,
			tags={'parrying'},
			timelines=animation.strip(strips.power_parry,function(self,offset)
				self.graphic=kit.power_parry_recovery+15*(self.facing>>5)+offset
			end,'/tracking'),
		},
		pushed={entering_state=pushed,update=push},
		flattened={
			update=slow_down,
			timelines = { handling = {
				def = {
					phase = 'physical', clock_source = clock.manual,
					frames = timeline.range(compression.turns),
					apply = function(self, tick) compress(self, tick + 1) end,
				},
				on_finished = crushed,
			} },
		},
		carried={entering_state=carried,update=carry_step},
		rebound={
			entering_state=rebound,
			update=function(self)
				if self.vz<=0 and self.z==0 then return '/power/second_bounce' end
				rebound_step(self)
			end,
		},
		second_bounce={
			entering_state=function(self)
				self.vx,self.vz=self.vx >>> 1,(-self.vz)>>1
				self.graphic=self.base+3
				rebound_step(self)
			end,
			update=function(self)
				if self.vz<=0 and self.z==0 then
					return finish_goal(self,'/power/stripped')
				end
				rebound_step(self)
			end,
		},
	}
end

return {states=states,resolve=resolve}
