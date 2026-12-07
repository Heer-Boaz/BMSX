local ball_flags<const> = require('rules/ball_flags')
local state<const> = require('actors/goalkeeper/states')
local kit<const> = require('content/goalkeeper_poses')
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local geo<const> = require('game/geometry')
local random<const> = require('game/random')
local sound<const> = require('game/sound')
local claim<const> = require('services/possession').claim_for_restart
local move<const> = require('actors/goalkeeper/movement').step
local ball_physics<const> = require('game/ball')
local award<const> = require('game/score').award
local effects<const> = require('game/field_effects')
local net<const> = require('game/goal_net')
local wait<const> = coroutine.yield

-- 12ec2. DBRA does not spend the ninety hold ticks until the keeper
-- reaches 1900. Only VX decays: the keeper, not the clock, sets the goal.
local flatten<const> = function(match,goalkeeper)
	local ball<const> = match.ball
	local body_sprite<const> = goalkeeper.side==1 and kit.flattened_west_goal or kit.flattened_east_goal
	local velocity_x,velocity_y<const> = geo.vector(goalkeeper.side==1 and 128 or 0,32)
	local hold_ticks=89
	sound.play(cues.keeper_crushed)
	repeat
		move(goalkeeper,velocity_x,velocity_y)
		if math.abs(goalkeeper.x)<0x1900 then hold_ticks=hold_ticks+1 else velocity_x=velocity_x-velocity_x//16 end
		goalkeeper.graphic=body_sprite;goalkeeper.layer2=body_sprite+1+((hold_ticks>>2)%3);goalkeeper.plain=2
		goalkeeper.squeeze=90-hold_ticks;goalkeeper.dust=hold_ticks+256
		wait();hold_ticks=hold_ticks-1
	until hold_ticks<0
	ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=ball.z&65535
	ball.flags=(ball.flags&0xfcff)|0x80;ball.speed=16;ball.parked=false
	goalkeeper.squeeze=nil;goalkeeper.dust=nil;goalkeeper.graphic=body_sprite+4;goalkeeper.layer2=body_sprite+5;goalkeeper.after_impact=256
end

-- 10e7c: suspend the pan, shake twice with the six original word
-- offsets and throw a random piece from x=1f00 (or -1f00) at each step.
rodata shake_steps: u16[] = {10,6,4,3,2,1}
local shake<const> = function(match,goalkeeper)
	local x<const>,y<const> = goalkeeper.x<0 and -0x1f00 or 0x1f00,goalkeeper.y
	for pass=1,2 do
		for i=0,6 do
			local debris_y<const> = y+(random.longword(match)&1023)
			local debris_kind<const> = 2+(((random.longword(match)&65535)*3)>>16)
			effects.emit(match.ball,debris_kind,x,debris_y,goalkeeper.shake_z)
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
	local body_sprite<const> = kit.carried_by_hyper_shot+(((ball.heading+64)&128)==0 and 9 or 0)
	local speed<const> = ball.speed>>1
	local velocity_x,velocity_y<const> = geo.vector(ball.heading,speed+(speed>>1))
	local vertical_speed,n=0x100000,5
	goalkeeper.fz=goalkeeper.z<<16
	repeat
		n=n-1
		if n<=0 then
			vertical_speed=math.max(-0x800000,vertical_speed-0x4000);goalkeeper.fz=goalkeeper.fz+vertical_speed
			if goalkeeper.fz//65536==0 then vertical_speed=0 end
		end
		move(goalkeeper,velocity_x,velocity_y);goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
		local back<const> = math.abs(goalkeeper.x)>=0x1b00 and ball.flags&2==0
		if back then
			ball.flags=ball.flags|2;net.impact(match.net,ball);sound.play(cues.powered_net_impact) -- 12d62..12d72
		end
		net.step(match.net,ball,back)
		goalkeeper.graphic=body_sprite+(n<0 and 1 or 0);goalkeeper.layer2=goalkeeper.graphic+7;goalkeeper.plain=2
		if n<0 and n>=-11 then goalkeeper.layer3=body_sprite+4+((-n)>>2);goalkeeper.plain=2 else goalkeeper.layer3=0 end
		wait()
	until math.abs(goalkeeper.x)>=0x1d80
	goalkeeper.shake_z=goalkeeper.z;match.shake=coroutine.wrap(shake);match.shake(match,goalkeeper)
	goalkeeper.x=goalkeeper.side==1 and -0x1d80 or 0x1d80;goalkeeper.fx=(goalkeeper.x<<16)|(goalkeeper.fx&65535)
	ball.flags=(ball.flags&0xfcff)|0x80;ball.heading=(128-goalkeeper.facing)&255;ball.parked=false
	ball.x=(goalkeeper.x<<16)|(ball.x&65535);ball.y=(goalkeeper.y<<16)|(ball.y&65535);ball.z=(goalkeeper.z<<16)|(ball.z&65535)
	velocity_x=goalkeeper.side==1 and 0x200000 or -0x200000;vertical_speed=0x400000
	goalkeeper.layer2=0;goalkeeper.layer3=0;goalkeeper.plain=0
	for bounce=0,1 do
		goalkeeper.graphic=body_sprite+2+bounce
		repeat
			vertical_speed=math.max(-0x800000,vertical_speed-0x2c000);goalkeeper.fz=goalkeeper.fz+vertical_speed
			if goalkeeper.fz<0 then goalkeeper.fz=goalkeeper.fz&65535 end
			move(goalkeeper,velocity_x,0);goalkeeper.z=goalkeeper.fz//65536;goalkeeper.draw_z=goalkeeper.z
			ball_physics.advance(ball,match.field_clock+match.tick);net.step(match.net,ball,false)
			wait()
		until vertical_speed<=0 and goalkeeper.z==0
		velocity_x=velocity_x//2;vertical_speed=(-vertical_speed)>>1
	end
	goalkeeper.hyper_landed=true
end

local impact<const> = function(match,goalkeeper,hyper)
	goalkeeper.layer2=0;goalkeeper.layer3=0;goalkeeper.layer4=0;goalkeeper.plain=0;goalkeeper.movement=state.movement.action_pose
	if hyper then carry(match,goalkeeper) else flatten(match,goalkeeper) end
	goalkeeper.impact=nil;match.impact=nil;match.tracking.lock=nil;match.tracking.locked=false
	award(match,match.field_clock+match.tick)
end

-- 7aaa posts the interrupt AFTER the keeper slot; the ball completes
-- its own flight step. 11028 handles the pending hit on the next turn.
local hit<const> = function(match,goalkeeper)
	goalkeeper.power_hit=false
	local ball<const> = match.ball
	local hyper<const> = ball.flags&ball_flags.hyper~=0
	local crush=hyper
	if not hyper and goalkeeper.y>=0xb80 and goalkeeper.y<=0x1080 then
		local catch_roll<const> = random.advance(match)&15
		crush=catch_roll==15 or ((match.teams[goalkeeper.side].catch~128)-128)<catch_roll
	end
	if not crush then
		-- 11052: the save becomes an ordinary, loose ball, NOT keeper
		-- possession. The rebound heading uses the cabinet clock byte.
		ball.flags=ball.flags&0xfeff;claim(match,goalkeeper);goalkeeper.has_ball=false;ball.flags=ball.flags&0x7fff
		ball.heading=(match.field_clock+match.tick+128)&255;ball.speed=ball.speed>>1
		ball.vz=0x180000+((((random.advance(match)&255)~128)-128)<<4)
		goalkeeper.save_stage=state.save.tracking;goalkeeper.parry=0;sound.play(cues.power_parry)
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
	local body_sprite<const> = kit.power_parry_recovery+15*(goalkeeper.facing>>5)
	goalkeeper.movement=state.movement.action_pose;goalkeeper.graphic=body_sprite+(n<16 and n>>3 or (n<40 and 2 or 3+((n-40)>>3)))
	goalkeeper.parry=n+1
	return true
end
return {resolve_hit=hit,advance_parry=parry}
