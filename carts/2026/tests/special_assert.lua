require('tests/football_world')
local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local possession<const> = require('services/possession')
local kick<const> = require('game/kick')

-- Controlled World positions, not playback. Give a teammate the ball;
-- the normal joystick/pass handler computes and ranks the actual landing.
local setup<const> = function(seconds,clock,tied)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	for i=1,246 do match.advance(m,0) end
	local a<const>,r<const>,b<const> = m.players[3],m.players[1],m.ball
	if m.owner then m.owner.has_ball=false end
	m.owner=a;assign(m.cup.pads[0],a);a.has_ball=true
	a.x,a.y,a.facing,a.target=0x800,0xe00,128,128
	r.x,r.y=-0x280,0xe00
	b.x,b.y,b.z=a.x<<16,a.y<<16,0;b.flags=0x8000
	m.field_clock=clock-m.tick
	m.score.minutes=0;m.score.seconds=seconds;m.score.fraction=50
	if tied then m.score.goals[0],m.score.goals[1]=1,1 end
	return m
end

-- Per-turn signature of the cutaway, including the return to live play.
local sample<const> = function(hash, m, shot)
	local actor<const>, ball<const>, camera<const> = shot.actor, m.ball, m.tracking
	hash = ((hash * 31 + actor.x) * 31 + actor.y) * 31 + actor.z
	hash = ((hash * 31 + ball.x) * 31 + ball.y) * 31 + ball.z
	hash = ((hash * 31 + camera.height) * 31 + camera.offset_y) * 31 + shot.light
	hash = ((hash * 31 + shot.graphic) * 31 + shot.caption) * 31 + (shot.aura or -1)
	return hash * 31 + (shot.hud and 1 or 0)
end

local fire<const> = function(v,sec,tick,expected)
	local m<const> = setup(sec,tick,v==2)
	match.advance(m,40)
	local g<const>,b<const> = m.special,m.ball
	assert(g and g.actor==m.players[1] and g.variant==v and m.phase==8)
	local signature = 0
	local first,caption,total=0,0,0
	local clock<const> = m.score.fraction
	repeat
		match.advance(m,0)
		signature = sample(signature,m,g)
		if g.graphic~=0 then first=first+1 end
		if g.caption~=0 then caption=caption+1 end
		assert(m.score.fraction==clock and m.score.seconds==sec,'clock during special')
		total=total+1
	until not b.parked or total>300
	assert(first==(v==0 and 195 or (v==1 and 221 or 234)) and caption==110,'World cut to kick: '..first..' / '..caption)
	assert(m.phase==1 and not b.parked and m.owner==g.actor and not g.actor.has_ball)
	assert(b.speed==64 and b.heading==128 and b.flags&0x300==(v==2 and 0x300 or 0x100))
	assert(b.z//65536==(v==1 and 0x60 or 0x120) and ((v==2 and m.hyper_used) or (v~=2 and m.super_used)))
	for i=1,400 do
		match.advance(m,0)
		if m.special then signature = sample(signature,m,g) end
		if m.phase==2 or m.phase==1 and b.flags&0x100==0 then break end
	end
	assert(signature==expected,'signature '..signature)
	-- These positions beat the keeper to the plane. 7dbe preserves the
	-- power bits in a direct goal; 16f0c and the scoring task clear them after the goal wait.
	assert(m.phase==2 and m.score.goals[0]==(v==2 and 2 or 1) and b.flags&0x100~=0)
	for i=1,29 do match.advance(m,0) end
	assert(b.flags&0x100~=0)
	match.advance(m,0)
	assert(b.flags&0x300==0 and not m.special)
end

return {kind='unit',phase_cycles={bicycle=180000000,overhead=180000000,hyper=180000000,
	refusals=180000000,keeper_box=150000000},tests={
	bicycle=function() fire(0,20,0xb6a,-58802278) end,
	overhead=function() fire(1,5,0xb6b,14428065) end,
	hyper=function() fire(2,12,0xb70,-950893755) end,
	refusals=function()
		for i=1,8 do
			local m<const> = setup(i==1 and 4 or (i==2 and 21 or 15),0xb6a,false)
			local a<const>,r<const> = m.owner,m.players[1]
			if i==3 then m.super_used=true
			elseif i==4 then r.captain=false
			elseif i==5 then r.x=-0x1200
			elseif i==6 then r.y=0x1900
			elseif i==7 then r.action=5 end
			kick.pass(m,a,a.x,a.y,i==8 and 32 or 35,i==8 and 0x800 or 0x1500)
			assert(m.phase==1 and not m.special and m.ball.kicks~=0)
			m.scene:dispose()
		end
	end,
	keeper_box=function()
		for which=0,2 do
			local m<const> = setup(15,0xb6b,false)
			local a<const>,b<const> = m.players[22],m.ball
			a.x,a.y=-0x1700,which==1 and 0x1081 or 0xe00
			a.fx,a.fy=a.x<<16,a.y<<16
			b.speed=64;b.heading=128;b.flags=which==2 and 0x1300 or 0x1100;b.z=0x120<<16
			b.x,b.y=(a.x+40)<<16,a.y<<16
			assert(not possession.resolve_power_contact(m) and m.phase==1 and b.flags&0x100~=0,'half-open right edge')
			b.x=(a.x+39)<<16
			m.rng=0x9630 -- 1fbc -> low nibble 6; team threshold decides, not a goal at issue.
			if which==0 then m.teams[1].catch=0 end
			assert(possession.resolve_power_contact(m) and m.phase==1)
			a:update()
			if which==1 then
				assert(m.phase==1 and m.owner==a and not a.has_ball and b.speed==32 and b.flags&0x300==0)
			else
				assert(m.phase==9 and m.score.goals[0]==0 and b.parked)
				-- The push to the goal line is not part of the 90 compression
				-- poses. The goal is awarded on the turn after the final pose.
				local compressed = 0
				for i = 1, 300 do
					if m.phase ~= 9 then break end
					if which == 0 then
						if a.x <= -0x1900 then compressed = compressed + 1 end
						assert(a.squeeze == compressed and a.dust == 346 - compressed)
						assert(m.score.goals[0] == 0 and b.parked)
					end
					match.advance(m, 0)
				end
				if which == 0 then assert(compressed == 90 and a.squeeze == nil) end
				assert(m.phase==2 and m.score.goals[0]==1 and not b.parked)
				if which==2 then
					for i=1,60 do match.advance(m,0) end
					assert(a.graphic==0x1182,'stripped pose through celebration')
				end
			end
			m.scene:dispose()
		end
	end,
}}
