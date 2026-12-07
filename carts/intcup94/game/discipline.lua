local match_phase<const> = require('rules/match_phase')
local control<const> = require('game/controls')
local stands<const> = require('game/stands')
local card<const> = require('game/card_scene')
local free<const> = require('game/free_kick')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local geo<const> = require('game/geometry')
local player<const> = require('game/player')
local formation_home<const> = require('game/celebration_motion').home
local set<const> = require('game/set_piece_actor')
local service<const> = require('game/keeper_service')
local slide<const> = require('game/score').slide
local pk<const> = require('game/penalties')

-- The foul controller is independent of the ball and of task 28 (the
-- referee). The box test at 17da2 is signed by the DEFENDING team.
local advance<const> = function(match)
	local restart<const> = match.set_piece
	if restart.restart then return end
	if not restart.scene then restart.scene=coroutine.wrap(card.run) end
	restart.scene(match,restart);card.overlay(match,restart)
	if restart.ready then
		stands.interruption() -- 17d32, after the referee releases the players
		local x<const> = restart.side==0 and -restart.x or restart.x
		if x>=0x1200 and x<0x1a00 and restart.y>=0x580 and restart.y<0x1580 then
			match.tracking.lock=nil;match.phase=match_phase.regulation_penalty
			match.score.caption=0;pk.begin(match,restart.side)
		else free.begin(match,restart) end
	end
end
-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(match,keys)
	local restart<const>,ball<const> = match.set_piece,match.ball
	if restart.kickoff then
		local n<const> = restart.kickoff
		if n>=64 and n<185 then
			match.score.caption=2;match.score.slide=(restart.side==0 and 1 or -1)*slide(n-64)
		end
		if n==185 then set.whistle(match);match.ref.busy=false
		else restart.kickoff=n+1 end
		return
	end
	local p<const> = match.shootout
	local outcome<const> = pk.advance(match,keys,(match.field_clock+match.tick)&65535)
	if p.resolved==3 and p.after==0 then
		local s<const> = match.score
		s.side=restart.side;s.goals[restart.side]=(s.goals[restart.side]+1)&65535
		if p.taker then p.taker.goals=p.taker.goals+1;p.taker.total=p.taker.total+1 end
	end
	if outcome==0 then return end
	match.shootout=nil;match.score.caption=0
	local c<const> = match.tracking
	c.angle,c.height,c.focal=128,120,344;camera.latch(c)
	c.offset_x,c.offset_y,c.locked=0,0,false;match.ref.busy=false
	if match.owner then match.owner.has_ball=false end
	ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
	ball.flags=ball.flags&0xe400;ball.parked=false
	if outcome==3 then
		ball.x,ball.y,ball.z=0,0xe80<<16,0
		match.scroll_x,match.scroll_y=0,160;c.lock=ball;restart.kickoff=1
		for i=1,22 do
			local a<const> = match.players[i]
			if a.slot~=10 then
				a.x,a.y=formation_home(match,a);a.facing=geo.polar(-a.x,0xe80-a.y)
				a.target=a.facing;a.task=0;a.place=0;a.has_ball=false
				player.stand(a,((a.facing+16)&255)>>5)
			end
			a.scale,a.screen_x,a.screen_y=camera.project(match,a.x,a.y,0)
		end
		relations.rank(match,match.ranks,0,0xe80,true);control.claim(match,match.ranks[1-restart.side][1])
	else
		-- 19186..191ec: the defending keeper receives the ball in hand.
		local k<const> = match.players[(1-restart.side)*11+11]
		k.x,k.y,k.z=k.side==0 and 0x1800 or -0x1800,0xe00,0
		k.fx,k.fy,k.fz=k.x<<16,k.y<<16,0
		ball.x,ball.y,ball.z=k.fx,k.fy,0xc0<<16;ball.parked=true
		set.claim(match,k);k.mode=0;k.service=service.turn;k.service_tick=0
		control.claim(match,k)
		match.tracking.lock=k;match.scroll_x,match.scroll_y=k.x//16,160
		match.stop_x,match.stop_y=k.x,k.y;match.phase=match_phase.keeper_possession;match.set_piece=nil
		for i=1,22 do
			local a<const> = match.players[i]
			if a.slot~=10 then a.place=1 end
		end
	end
end
return {advance=advance,penalty=penalty}
