local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local geo<const> = require('game/geometry')
local random<const> = require('game/random')
local sound<const> = require('game/sound')
local claim<const> = require('game/set_piece_actor').claim
local move<const> = require('game/keeper_motion').move
local ball_physics<const> = require('game/ball')
local award<const> = require('game/score').award
local effects<const> = require('game/field_effects')
local net<const> = require('game/goal_net')
local wait<const> = coroutine.yield

-- 12ec2. DBRA does not spend the ninety hold ticks until the keeper
-- reaches 1900. Only VX decays: the keeper, not the clock, sets the goal.
local flatten<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	local base<const> = goalkeeper.side==1 and 0x11d9 or 0x11df
	local vx,vy<const> = geo.vector(goalkeeper.side==1 and 128 or 0,32)
	local left=89
	sound.play(cues.keeper_crushed)
	repeat
		move(goalkeeper,vx,vy)
		if math.abs(goalkeeper.x)<0x1900 then left=left+1 else vx=vx-vx//16 end
		goalkeeper.graphic=base;goalkeeper.layer2=base+1+((left>>2)%3);goalkeeper.plain=2
		goalkeeper.squeeze=90-left;goalkeeper.dust=left+256
		wait();left=left-1
	until left<0
	ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=ball.z&65535
	ball.flags=(ball.flags&0xfcff)|0x80;ball.speed=16;ball.parked=false
	goalkeeper.squeeze=nil;goalkeeper.dust=nil;goalkeeper.graphic=base+4;goalkeeper.layer2=base+5;goalkeeper.after_impact=256
end

-- 10e7c: suspend the pan, shake twice with the six original word
-- offsets and throw a random piece from x=1f00 (or -1f00) at each step.
rodata shake_steps: u16[] = {10,6,4,3,2,1}
local shake<const> = function(match,goalkeeper)
	local x<const>,y<const> = goalkeeper.x<0 and -0x1f00 or 0x1f00,goalkeeper.y
	for pass=1,2 do
		for i=0,6 do
			local py<const> = y+(random.longword(match)&1023)
			local k<const> = 2+(((random.longword(match)&65535)*3)>>16)
			effects.emit(match.ball,k,x,py,goalkeeper.shake_z)
			if i==6 then break end
			local dx<const> = shake_steps[i]
			match.scroll_x=match.scroll_x+dx;wait();wait()
			match.scroll_x=match.scroll_x-dx;wait();wait()
		end
		for i=1,24 do wait() end
	end
	match.shake=nil
end

-- 12cb2. Hyper carries the keeper and ball into the back of the goal;
-- after the rebound the keeper must actually land twice before the award.
local carry<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	local base<const> = 0x117f+(((ball.heading+64)&128)==0 and 9 or 0)
	local speed<const> = ball.speed>>1
	local vx,vy<const> = geo.vector(ball.heading,speed+(speed>>1))
	local vz,n=0x100000,5
	goalkeeper.fz=goalkeeper.z<<16
	repeat
		n=n-1
		if n<=0 then
			vz=math.max(-0x800000,vz-0x4000);goalkeeper.fz=goalkeeper.fz+vz
			if goalkeeper.fz//65536==0 then vz=0 end
		end
		move(goalkeeper,vx,vy);goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
		local back<const> = math.abs(goalkeeper.x)>=0x1b00 and ball.flags&2==0
		if back then
			ball.flags=ball.flags|2;net.impact(match.net,ball);sound.play(cues.powered_net_impact) -- 12d62..12d72
		end
		net.step(match.net,ball,back)
		goalkeeper.graphic=base+(n<0 and 1 or 0);goalkeeper.layer2=goalkeeper.graphic+7;goalkeeper.plain=2
		if n<0 and n>=-11 then goalkeeper.layer3=base+4+((-n)>>2);goalkeeper.plain=2 else goalkeeper.layer3=0 end
		wait()
	until math.abs(goalkeeper.x)>=0x1d80
	goalkeeper.shake_z=goalkeeper.z;match.shake=coroutine.wrap(shake);match.shake(match,goalkeeper)
	goalkeeper.x=goalkeeper.side==1 and -0x1d80 or 0x1d80;goalkeeper.fx=(goalkeeper.x<<16)|(goalkeeper.fx&65535)
	ball.flags=(ball.flags&0xfcff)|0x80;ball.heading=(128-goalkeeper.facing)&255;ball.parked=false
	ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=(goalkeeper.z<<16)|(ball.z&65535)
	vx=goalkeeper.side==1 and 0x200000 or -0x200000;vz=0x400000
	goalkeeper.layer2=0;goalkeeper.layer3=0;goalkeeper.plain=0
	for bounce=0,1 do
		goalkeeper.graphic=base+2+bounce
		repeat
			vz=math.max(-0x800000,vz-0x2c000);goalkeeper.fz=goalkeeper.fz+vz
			if goalkeeper.fz<0 then goalkeeper.fz=goalkeeper.fz&65535 end
			move(goalkeeper,vx,0);goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
			ball_physics.advance(ball,match.field_clock+match.tick);net.step(match.net,ball,false)
			wait()
		until vz<=0 and goalkeeper.z==0
		vx=vx//2;vz=(-vz)>>1
	end
	goalkeeper.hyper_landed=true
end

local impact<const> = function(match,goalkeeper,hyper)
	goalkeeper.layer2=0;goalkeeper.layer3=0;goalkeeper.layer4=0;goalkeeper.plain=0;goalkeeper.motion=0
	if hyper then carry(match,goalkeeper) else flatten(match,goalkeeper) end
	goalkeeper.impact=nil;match.impact=nil;match.tracking.lock=nil;match.tracking.locked=false
	award(match,match.field_clock+match.tick)
end

-- 7a8a -> 827e: a powered ball bypasses all outfield contacts. Only
-- the opposing keeper's actual half-open box can take the interrupt.
local contact<const> = function(match)
	local ball<const> = match.ball
	local goalkeeper<const> = match.players[(1-(ball.flags&1))*11+11]
	if goalkeeper.impact or goalkeeper.parry or goalkeeper.mode>=2 and goalkeeper.mode<=4 or goalkeeper.service~=0 then return end
	if ((ball.x//65536-goalkeeper.x+40)&65535)>=80 or ((ball.y//65536-goalkeeper.y+32)&65535)>=64 or ((ball.z//65536-goalkeeper.z)&65535)>=0x1c0 then return end
	goalkeeper.power_hit=true
end
-- 7aaa posts the interrupt AFTER the keeper slot; the ball completes
-- its own flight step. 11028 handles the pending hit on the next turn.
local hit<const> = function(match,goalkeeper)
	goalkeeper.power_hit=false
	local ball<const> = match.ball
	local hyper<const> = ball.flags&0x200~=0
	local crush=hyper
	if not hyper and goalkeeper.y>=0xb80 and goalkeeper.y<=0x1080 then
		local r<const> = random.advance(match)&15
		crush=r==15 or ((match.teams[goalkeeper.side].catch~128)-128)<r
	end
	if not crush then
		-- 11052: the save becomes an ordinary, loose ball, NOT keeper
		-- possession. The rebound heading uses the cabinet clock byte.
		ball.flags=ball.flags&0xfeff;claim(match,goalkeeper);goalkeeper.has_ball=false;ball.flags=ball.flags&0x7fff
		ball.heading=(match.field_clock+match.tick+128)&255;ball.speed=ball.speed>>1
		ball.vz=0x180000+((((random.advance(match)&255)~128)-128)<<4)
		goalkeeper.mode=0;goalkeeper.parry=0;sound.play(cues.power_parry)
		return
	end
	match.score.powered=true -- 12cbc / 12ec8, survives the later ball-flag clear
	match.phase=match_phase.keeper_impact;match.impact=goalkeeper;ball.parked=true
	match.tracking.lock=goalkeeper;match.tracking.locked=true
	goalkeeper.impact=coroutine.wrap(impact);goalkeeper.impact(match,goalkeeper,hyper)
end

-- 132fa: the keeper who parried is busy for 16+24+32 ticks.
local parry<const> = function(goalkeeper)
	local n<const> = goalkeeper.parry
	if n==72 then goalkeeper.parry=nil;return false end
	local base<const> = 0x1086+15*(goalkeeper.facing>>5)
	goalkeeper.motion=0;goalkeeper.graphic=base+(n<16 and n>>3 or (n<40 and 2 or 3+((n-40)>>3)))
	goalkeeper.parry=n+1
	return true
end
return {contact=contact,hit=hit,parry=parry}
