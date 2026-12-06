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
local advance<const> = function(m)
	local g<const> = m.set_piece
	if g.restart then return end
	if not g.scene then g.scene=coroutine.wrap(card.run) end
	g.scene(m,g);card.overlay(m,g)
	if g.ready then
		stands.interruption() -- 17d32, after the referee releases the players
		local x<const> = g.side==0 and -g.x or g.x
		if x>=0x1200 and x<0x1a00 and g.y>=0x580 and g.y<0x1580 then
			m.tracking.lock=nil;m.phase=7
			m.score.caption=0;pk.begin(m,g.side)
		else free.begin(m,g) end
	end
end
-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(m,keys)
	local g<const>,b<const> = m.set_piece,m.ball
	if g.kickoff then
		local n<const> = g.kickoff
		if n>=64 and n<185 then
			m.score.caption=2;m.score.slide=(g.side==0 and 1 or -1)*slide(n-64)
		end
		if n==185 then set.whistle(m);m.ref.busy=false
		else g.kickoff=n+1 end
		return
	end
	local p<const> = m.shootout
	local outcome<const> = pk.advance(m,keys,(m.field_clock+m.tick)&65535)
	if p.resolved==3 and p.after==0 then
		local s<const> = m.score
		s.side=g.side;s.goals[g.side]=(s.goals[g.side]+1)&65535
		if p.taker then p.taker.goals=p.taker.goals+1;p.taker.total=p.taker.total+1 end
	end
	if outcome==0 then return end
	m.shootout=nil;m.score.caption=0
	local c<const> = m.tracking
	c.angle,c.height,c.focal=128,120,344;camera.latch(c)
	c.offset_x,c.offset_y,c.locked=0,0,false;m.ref.busy=false
	if m.owner then m.owner.has_ball=false end
	b.speed,b.vz,b.vx,b.vy,b.old_speed=0,0,0,0,0
	b.flags=b.flags&0xe400;b.parked=false
	if outcome==3 then
		b.x,b.y,b.z=0,0xe80<<16,0
		m.scroll_x,m.scroll_y=0,160;c.lock=b;g.kickoff=1
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot~=10 then
				a.x,a.y=formation_home(m,a);a.facing=geo.polar(-a.x,0xe80-a.y)
				a.target=a.facing;a.task=0;a.place=0;a.has_ball=false
				player.stand(a,((a.facing+16)&255)>>5)
			end
			a.scale,a.screen_x,a.screen_y=camera.project(m,a.x,a.y,0)
		end
		relations.rank(m,m.ranks,0,0xe80,true);control.claim(m,m.ranks[1-g.side][1])
	else
		-- 19186..191ec: the defending keeper receives the ball in hand.
		local k<const> = m.players[(1-g.side)*11+11]
		k.x,k.y,k.z=k.side==0 and 0x1800 or -0x1800,0xe00,0
		k.fx,k.fy,k.fz=k.x<<16,k.y<<16,0
		b.x,b.y,b.z=k.fx,k.fy,0xc0<<16;b.parked=true
		set.claim(m,k);k.mode=0;k.service=service.turn;k.service_tick=0
		control.claim(m,k)
		m.tracking.lock=k;m.scroll_x,m.scroll_y=k.x//16,160
		m.stop_x,m.stop_y=k.x,k.y;m.phase=4;m.set_piece=nil
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot~=10 then a.place=1 end
		end
	end
end
return {advance=advance,penalty=penalty}
