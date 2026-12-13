local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local ball_flags<const> = require('rules/ball_flags')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local divs<const> = require('game/words').divs
local next_word<const> = require('game/random').advance
local steps<const>: *word = geo.ref_step
local state<const> = require('actors/referee/states')
local strips<const> = require('content/referee_poses')
local info<const> = require('game/player_info')
local wait<const> = coroutine.yield
local referee_actor<const> = {}
setmetatable(referee_actor, { __index = world_object })

-- A cue and a measured step belong to entering the pose, including the
-- first one. Neither the decision nor its duration depends on the artwork.
local enter_pose<const> = function(official,beat)
	official.pose=beat.pose
	if beat.blow then sound.play(cues.whistle) end
	if beat.step then official.x=official.x+((official.facing==0 and beat.step or -beat.step)<<16) end
end

-- Referee task 20bc8/20bee. This US-FRA field entry already has the
-- official facing the centre. The presentation releases him before P1.
function referee_actor.register()
	prefab.define({
		def_id = 'referee',
		class = referee_actor,
		defaults = {x=0,y=0x1000<<16,facing=192,aim=192,busy=true,activity=state.watching,remaining=0,cell=0,pose=0,cycle=0,vx=0},
	})
end

-- 2071a: only a foul-producing contact asks the official. His view
-- is a world-space box and a forward half-plane, not a random roll.
function referee_actor:judge_contact(match,challenger,opponent)
	if match.phase~=match_phase.open_play or match.ball.flags&ball_flags.powered~=0 or self.busy or challenger.is_goalkeeper then return end
	if ((challenger.screen_x+176)&65535)>=352 or ((challenger.screen_y+32)&65535)>=480 then return end
	local dx<const>,dy<const> = challenger.x-self.x//65536,challenger.y-self.y//65536
	if ((dx+0x4c0)&65535)>=0x980 or ((dy+0x4c0)&65535)>=0x980 then return end
	-- dbb0 adds the selected member's challenge bonus to +32. +93
	-- belongs to the two SUPER GUARD escorts (302e2), not ordinary AI pursuit.
	if match.teams[challenger.side].ref_exempt then return end
	local heading<const> = geo.polar(dx,dy)
	if ((heading-self.facing+64)&255)>=128 then return end
	local x<const>,y<const> = (challenger.x+opponent.x)//2,(challenger.y+opponent.y)//2
	local restart<const> = {offender=challenger,officiated=match.teams[challenger.side].count>0 and match.cup.pads[challenger.last_port],side=1-challenger.side,x=math.max(-0x1900,math.min(0x1900,x)),
		y=math.max(0x200,math.min(0x1800,y)),heading=(heading+16)&0xe0,kind=3,age=0}
	match.phase=match_phase.foul;match.set_piece=restart;match.stop_x=restart.x;match.stop_y=restart.y
	match.ball.flags=match.ball.flags|0x800;match.line_pending=false
	self.busy=true
end

function referee_actor:update(match)
	if self.card_task then self.card_task();return end
	if match.phase==match_phase.foul then
		local restart<const> = match.set_piece
		if restart.card_requested then
			restart.card_requested=false
			self.card_task=coroutine.wrap(self.present_card)
			self.card_task(self,match,restart)
			return
		end
		if not restart.restart then return end
	end
	-- 20a98 / 20ae0: the official runs to the crossing or corner,
	-- turns, then points. His ordinary watch-ball RNG does not run here.
	local restart<const> = self.signal
	if restart then
		self.busy=true;self.signal=nil
		local left<const> = restart.kind==2 and restart.x<self.x//65536 or restart.kind==1 and restart.x<0
		local dx<const> = restart.x+(left and 256 or -256)-self.x//65536
		local dy<const> = restart.y+(restart.kind==1 and (restart.y>=0xe80 and 64 or -64) or 0)-self.y//65536
		local heading<const>,d<const> = geo.polar(dx,dy)
		self.activity=state.running_to_mark;self.aim=(heading+16)&0xe0;self.mirror=left;self.cycle=0;self.step=0
		self.remaining=d//36-1
		self.x=self.x&0xffff0000;self.y=self.y&0xffff0000
		if self.remaining>0 then self.vx=divs(dx<<16,self.remaining+1);self.vy=divs(dy<<16,self.remaining+1) end
	end
	if self.activity==state.running_to_mark then
		if self.remaining>0 then
			self.remaining=self.remaining-1;self.x=self.x+self.vx;self.y=self.y+self.vy
			self.step=self.step+42130
			if self.step>=65536 then self.step=self.step-65536;self.cycle=(self.cycle+4)&31 end
			local d<const> = ((self.aim-self.facing+128)&255)-128
			self.facing=(self.facing+math.max(-8,math.min(8,d)))&255
			return
		end
		self.activity=state.turning_to_line;self.aim=self.y//65536>=0xe80 and 192 or 64
	end
	if self.activity==state.turning_to_line then
		if match.phase~=match_phase.ball_out then self.remaining=0;self.activity=state.watching
		elseif self.facing~=self.aim then
			local d<const> = ((self.aim-self.facing+128)&255)-128
			self.facing=(self.facing+math.max(-8,math.min(8,d)))&255;return
		else
			self.activity=state.indicating_restart;self.cell=1
			local first<const> = strips.point[1]
			enter_pose(self,first);self.remaining=first.ticks
		end
	end
	if self.activity==state.indicating_restart then
		if self.remaining==0 then
			local next_pose<const> = strips.point[self.cell+1]
			if next_pose then
				self.cell=self.cell+1;enter_pose(self,next_pose);self.remaining=next_pose.ticks
			elseif match.phase==match_phase.ball_out then self.remaining=strips.restart_poll_ticks
			else self.activity=state.watching end
		end
		if self.activity==state.indicating_restart then self.remaining=self.remaining-1;return end
	end
	if match.tick<118 then return end -- 9c4: opening whistle task is signalled
	if match.tick==118 then self.remaining=79;self.activity=state.awaiting_kickoff end
	if self.activity==state.awaiting_kickoff then
		if self.remaining>0 then self.remaining=self.remaining-1;return end
		self.strip=strips.whistle;self.cell=1;self.remaining=strips.whistle[1].ticks;enter_pose(self,strips.whistle[1]);self.activity=state.whistling
	end
	-- 21588, 215d8 and 21082 share the four gestures; the whistle and the step
	-- belong to specific poses, independently of their composite numbers.
	if self.activity>=state.whistling and self.activity<=state.regaining_balance then
		if self.remaining==0 then
			self.cell=self.cell+1
			local next_pose<const> = self.strip[self.cell]
			if not next_pose then
				if self.activity==state.evading then self.activity=state.slowing
				else self.activity=state.watching;self.pose=0 end
			else
				enter_pose(self,next_pose);self.remaining=next_pose.ticks
			end
		end
		if self.remaining~=0 then
			self.remaining=self.remaining-1
			if self.activity==state.evading then self.x=self.x+(self.vx<<16) end
			return
		end
	end
	if self.activity==state.slowing then
		local delta<const> = self.vx//8
		if delta==0 then self.activity=state.regaining_balance;self.strip=strips.regain_balance;self.cell=1;enter_pose(self,strips.regain_balance[1]);self.remaining=strips.regain_balance[1].ticks-1
		else self.vx=self.vx-delta;self.x=self.x+(self.vx<<16) end
		return
	end
	-- 20c1a..20ce6 samples a direction every seven ticks. A referee
	-- watching the ball is a real consumer of the same word as the teams.
	if self.remaining==0 then
		self.busy=false
		local dx<const>,dy<const> = match.ball.x//65536-self.x//65536,match.ball.y//65536-self.y//65536
		local heading<const> = geo.polar(dx,dy)
		self.aim=heading&0xf0;self.remaining=7
		local oct<const> = (self.aim+16)&0xe0
		if oct~=((self.facing+16)&0xe0) then self.activity=state.turning_to_ball
		elseif (oct&127)==64 and next_word(match)<255 then
			self.activity=state.gesturing;self.facing=self.facing<128 and 64 or 192
			self.strip=strips.gesture;self.cell=1;self.remaining=strips.gesture[1].ticks-1;enter_pose(self,strips.gesture[1]);return
		elseif dx>=-1152 and dx<1152 and dy>=-1152 and dy<1152 then
			self.activity=state.watching;self.facing=oct;self.cycle=0
		elseif (oct&127)==0 and next_word(match)<192 then
			self.activity=state.evading;self.strip=strips.evade;self.cell=1;self.remaining=strips.evade[1].ticks-1;enter_pose(self,strips.evade[1])
			self.facing=((self.facing+64)&128);self.vx=self.facing==0 and 13 or -13
			self.x=self.x+(self.vx<<16);return
		else self.activity=state.following_ball end
	end
	self.remaining=self.remaining-1
	if self.activity~=state.watching then
		local d<const> = ((self.aim-self.facing+128)&255)-128
		self.facing=(self.facing+math.max(-4,math.min(4,d)))&255
		if self.activity==state.following_ball then
			local oct<const> = self.facing>>4
			self.x=self.x+steps[oct];self.y=self.y+steps[(oct+12)&15];self.cycle=(self.cycle+1)&31
		end
	end
end
-- 20926 / 20e8c / 214da: the official whistles, walks to the
-- offender (one body length short), faces him, then raises the card.
function referee_actor:present_card(match,restart)
	local offender<const> = restart.offender
	self.facing=restart.heading;self.activity=state.whistling
	for index=1,#strips.whistle do
		local frame<const> = strips.whistle[index]
		enter_pose(self,frame)
		for tick=1,frame.ticks do wait() end
	end
	local x<const>,y<const> = self.x//65536,self.y//65536
	local dx<const>,dy<const> = offender.x-x,offender.y+(offender.y>=y and -256 or 256)-y
	local heading<const>,d<const> = geo.polar(dx,dy)
	local approach_ticks<const> = d//32
	self.activity=state.running_to_mark;self.cycle=0
	if approach_ticks>0 then
		local vx<const>,vy<const> = divs(dx<<16,approach_ticks),divs(dy<<16,approach_ticks)
		local frac=0;self.x=x<<16;self.y=y<<16
		for i=1,approach_ticks do
			self.x,self.y=self.x+vx,self.y+vy;frac=frac+37449
			if frac>=65536 then self.cycle=(self.cycle+4)&31;frac=frac-65536 end
			self.facing=geo.turn_toward(self.facing,heading);wait()
		end
	end
	self.facing=offender.y>=self.y//65536 and 64 or 192;self.activity=state.showing_card;restart.raised=true
	info.publish(match,offender) -- 20986: only once the official has reached the offender
	for index=1,#strips.card do
		local frame<const> = strips.card[index]
		enter_pose(self,frame)
		for tick=1,frame.ticks do wait() end
	end
	self.activity=state.watching;self.remaining=0;self.card_task=nil
end

return referee_actor
