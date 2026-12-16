local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- Controlled World positions, not playback. Give a teammate the ball;
-- the normal joystick/pass handler computes and ranks the actual landing.
local setup<const> = function(seconds,clock,tied,t)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0,t)
	for i=1,246 do match.advance(m,0) end
	local a<const>,r<const>,b<const> = m.players[3],m.players[1],m.ball
	if m.owner then m.owner.has_ball=false end
	m.owner=a;assign(m.cup.pads[0],a);a.has_ball=true
	a.x,a.y,a.facing,a.target=0x800,0xe00,128,128
	r.x,r.y=-0x280,0xe00
	b.x,b.y,b.z=a.x<<16,a.y<<16,0;b.flags=0x8000
	-- Settle possession before the directional pass; on the first touch
	-- either button would request an aerial finish instead.
	match.advance(m,0)
	m.field_clock=clock-m.tick
	m.score.minutes=0;m.score.seconds=seconds;m.score.fraction=50
	if tied then m.score.goals[0],m.score.goals[1]=1,1 end
	return m
end

-- A short flight with the keeper covering the near post leaves a
-- clear path to the net. The central long shot allows him to rush out.
local open_goal<const> = function(seconds,clock,tied,t)
	local m<const> = setup(seconds,clock,tied,t)
	m.players[3].x,m.players[1].x=-0x680,-0x1100
	m.ball.x=m.players[3].x<<16
	local keeper<const> = m.players[22]
	keeper.y=0x900
	keeper.fy=keeper.y<<16
	return m
end

local keeper_contact<const> = function(which,t)
	local m<const> = setup(15,0xb6b,false,t)
	local a<const>,b<const> = m.players[22],m.ball
	a.x,a.y=-0x1700,which==1 and 0x1081 or 0xe00
	a.fx,a.fy=a.x<<16,a.y<<16
	b.speed=64;b.heading=128;b.flags=which==2 and 0x1300 or 0x1100;b.z=0x120<<16
	b.x,b.y=(a.x+40)<<16,a.y<<16
	return m,a,b
end

return {pass=setup,open_goal=open_goal,keeper_contact=keeper_contact}
