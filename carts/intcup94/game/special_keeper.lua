local geo<const> = require('game/geometry')
local random<const> = require('game/random')
local sound<const> = require('game/sound')
local claim<const> = require('game/set_piece_actor').claim
local move<const> = require('game/keeper_motion').move
local ball<const> = require('game/ball')
local award<const> = require('game/score').award
local effects<const> = require('game/field_effects')
local net<const> = require('game/goal_net')
local wait<const> = coroutine.yield

-- 12ec2. DBRA does not spend the ninety hold ticks until the keeper
-- reaches 1900. Only VX decays: the keeper, not the clock, sets the goal.
local flatten<const> = function(m,a)
	local b<const> = m.ball
	local base<const> = a.side==1 and 0x11d9 or 0x11df
	local vx,vy<const> = geo.vector(a.side==1 and 128 or 0,32)
	local left=89
	sound.play(0x60)
	repeat
		move(a,vx,vy)
		if math.abs(a.x)<0x1900 then left=left+1 else vx=vx-vx//16 end
		a.graphic=base;a.layer2=base+1+((left>>2)%3);a.plain=2
		a.squeeze=90-left;a.dust=left+256
		wait();left=left-1
	until left<0
	b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.z=b.z&65535
	b.flags=(b.flags&0xfcff)|0x80;b.speed=16;b.parked=false
	a.squeeze=nil;a.dust=nil;a.graphic=base+4;a.layer2=base+5;a.after_impact=256
end

-- 10e7c: suspend the pan, shake twice with the six original word
-- offsets and throw a random piece from x=1f00 (or -1f00) at each step.
rodata shake_steps: u16[] = {10,6,4,3,2,1}
local shake<const> = function(m,a)
	local x<const>,y<const> = a.x<0 and -0x1f00 or 0x1f00,a.y
	for pass=1,2 do
		for i=0,6 do
			local py<const> = y+(random.longword(m)&1023)
			local k<const> = 2+(((random.longword(m)&65535)*3)>>16)
			effects.emit(m.ball,k,x,py,a.shake_z)
			if i==6 then break end
			local dx<const> = shake_steps[i]
			m.scroll_x=m.scroll_x+dx;wait();wait()
			m.scroll_x=m.scroll_x-dx;wait();wait()
		end
		for i=1,24 do wait() end
	end
	m.shake=nil
end

-- 12cb2. Hyper carries the keeper and ball into the back of the goal;
-- after the rebound the keeper must actually land twice before the award.
local carry<const> = function(m,a)
	local b<const> = m.ball
	local base<const> = 0x117f+(((b.heading+64)&128)==0 and 9 or 0)
	local speed<const> = b.speed>>1
	local vx,vy<const> = geo.vector(b.heading,speed+(speed>>1))
	local vz,n=0x100000,5
	a.fz=a.z<<16
	repeat
		n=n-1
		if n<=0 then
			vz=math.max(-0x800000,vz-0x4000);a.fz=a.fz+vz
			if a.fz//65536==0 then vz=0 end
		end
		move(a,vx,vy);a.z=a.fz//65536;a.draw_z=a.z
		local back<const> = math.abs(a.x)>=0x1b00 and b.flags&2==0
		if back then
			b.flags=b.flags|2;net.impact(m.net,b);sound.play(0x96) -- 12d62..12d72
		end
		net.step(m.net,b,back)
		a.graphic=base+(n<0 and 1 or 0);a.layer2=a.graphic+7;a.plain=2
		if n<0 and n>=-11 then a.layer3=base+4+((-n)>>2);a.plain=2 else a.layer3=0 end
		wait()
	until math.abs(a.x)>=0x1d80
	a.shake_z=a.z;m.shake=coroutine.wrap(shake);m.shake(m,a)
	a.x=a.side==1 and -0x1d80 or 0x1d80;a.fx=(a.x<<16)|(a.fx&65535)
	b.flags=(b.flags&0xfcff)|0x80;b.heading=(128-a.facing)&255;b.parked=false
	b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.z=(a.z<<16)|(b.z&65535)
	vx=a.side==1 and 0x200000 or -0x200000;vz=0x400000
	a.layer2=0;a.layer3=0;a.plain=0
	for bounce=0,1 do
		a.graphic=base+2+bounce
		repeat
			vz=math.max(-0x800000,vz-0x2c000);a.fz=a.fz+vz
			if a.fz<0 then a.fz=a.fz&65535 end
			move(a,vx,0);a.z=a.fz//65536;a.draw_z=a.z
			ball.advance(b,m.field_clock+m.tick);net.step(m.net,b,false)
			wait()
		until vz<=0 and a.z==0
		vx=vx//2;vz=(-vz)>>1
	end
	a.hyper_landed=true
end

local impact<const> = function(m,a,hyper)
	a.layer2=0;a.layer3=0;a.layer4=0;a.plain=0;a.motion=0
	if hyper then carry(m,a) else flatten(m,a) end
	a.impact=nil;m.impact=nil;m.tracking.lock=nil;m.tracking.locked=false
	award(m,m.field_clock+m.tick)
end

-- 7a8a -> 827e: a powered ball bypasses all outfield contacts. Only
-- the opposing keeper's actual half-open box can take the interrupt.
local contact<const> = function(m)
	local b<const> = m.ball
	local a<const> = m.players[(1-(b.flags&1))*11+11]
	if a.impact or a.parry or a.mode>=2 and a.mode<=4 or a.service~=0 then return end
	if ((b.x//65536-a.x+40)&65535)>=80 or ((b.y//65536-a.y+32)&65535)>=64 or ((b.z//65536-a.z)&65535)>=0x1c0 then return end
	a.power_hit=true
end
-- 7aaa posts the interrupt AFTER the keeper slot; the ball completes
-- its own flight step. 11028 handles the pending hit on the next turn.
local hit<const> = function(m,a)
	a.power_hit=false
	local b<const> = m.ball
	local hyper<const> = b.flags&0x200~=0
	local crush=hyper
	if not hyper and a.y>=0xb80 and a.y<=0x1080 then
		local r<const> = random.advance(m)&15
		crush=r==15 or ((m.teams[a.side].catch~128)-128)<r
	end
	if not crush then
		-- 11052: the save becomes an ordinary, loose ball, NOT keeper
		-- possession. The rebound heading uses the cabinet clock byte.
		b.flags=b.flags&0xfeff;claim(m,a);a.has_ball=false;b.flags=b.flags&0x7fff
		b.heading=(m.field_clock+m.tick+128)&255;b.speed=b.speed>>1
		b.vz=0x180000+((((random.advance(m)&255)~128)-128)<<4)
		a.mode=0;a.parry=0;sound.play(0x20)
		return
	end
	m.score.powered=true -- 12cbc / 12ec8, survives the later ball-flag clear
	m.phase=9;m.impact=a;b.parked=true
	m.tracking.lock=a;m.tracking.locked=true
	a.impact=coroutine.wrap(impact);a.impact(m,a,hyper)
end

-- 132fa: the keeper who parried is busy for 16+24+32 ticks.
local parry<const> = function(a)
	local n<const> = a.parry
	if n==72 then a.parry=nil;return false end
	local base<const> = 0x1086+15*(a.facing>>5)
	a.motion=0;a.graphic=base+(n<16 and n>>3 or (n<40 and 2 or 3+((n-40)>>3)))
	a.parry=n+1
	return true
end
return {contact=contact,hit=hit,parry=parry}
