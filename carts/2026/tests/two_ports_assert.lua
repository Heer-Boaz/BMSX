require('tests/football_world')
local world<const> = require('cartlib/world/world')
local step<const> = require('tests/cabinet_start').step
local cabinet<const> = require('game/cabinet')
local match<const> = require('game/match')
local controls<const> = require('game/controls')
local pk<const> = require('game/penalties')
local score<const> = require('game/score')
local kick<const> = require('game/kick')
local finish<const> = require('game/full_time')

local start<const> = function(credits,keys)
	local c<const> = world.spawn('session',{credits=credits})
	for i=1,3 do step(c,0) end
	step(c,keys)
	for t=1,2300 do
		step(c,t%60==20 and 0x1010 or 0)
		if c.current~=c then return c.current end
	end
	error('no paid field')
end
local choose<const> = function(m,side)
	-- P2's live two-flag chooser defaults to the right-hand field team.
	match.advance(m,0x1000);match.advance(m,0)
	if side==0 then match.advance(m,0x0400);match.advance(m,0) end
	match.advance(m,0x2000)
	for i=1,30 do match.advance(m,0) end
end

return {kind='unit',phase_cycles={two_members_one_team_never_share_an_actor=190000000},tests={
	two_coin_closures_not_held_starts=function()
		local c<const> = world.spawn('session')
		step(c,0x4040);step(c,0x4040);step(c,0);step(c,0)
		assert(c.credits==2)
		step(c,0x8080)
		assert(c.credits==0 and c.ports[0].paid and c.ports[1].paid)
		for i=1,5 do step(c,0x8080) end
		assert(c.credits==0 and c.phase==cabinet.choose)
		local one<const> = start(1,0x8080)
		assert(one.cup.pads[0].actor and not one.cup.pads[1].actor and one.cup.pads[1].stage==0)
		local right<const> = start(1,0x8000)
		assert(right.cup.pads[1].actor==right.players[12] and not right.cup.pads[0].actor and right.cup.side==1)
	end,
	left_joins_a_right_hand_cup=function()
		local m<const> = start(2,0x8000)
		match.advance(m,128);match.advance(m,16);match.advance(m,0);match.advance(m,4)
		match.advance(m,0);match.advance(m,32)
		for i=1,30 do match.advance(m,0) end
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		assert(m.teams[0].count==0 and m.teams[1].count==2 and q.captain==m.players[12] and p.captain==m.players[13])
		pk.begin(m)
		assert(m.shootout.taker==p and not m.shootout.goalkeeper.penalty.controller and m.shootout.first_side==1)
		controls.leave(m,p);pk.begin(m)
		assert(m.shootout.taker==q and m.shootout.side==1 and not m.shootout.goalkeeper.penalty.controller)
	end,
	two_members_one_team_never_share_an_actor=function()
		local m<const> = start(2,128)
		match.advance(m,0x8000);choose(m,0)
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		assert(m.teams[0].count==2 and m.teams[1].count==0 and p.captain==m.players[1] and q.captain==m.players[2])
		assert(p.member==q.member and p.dye==0 and q.dye==1)
		for i=1,850 do
			match.advance(m,(i%61<30 and 8 or 1)|((i%79<37 and 4 or 34)<<8))
			assert(p.actor~=q.actor and p.actor.control==p and q.actor.control==q)
		end
	end,
	away_release_is_not_home_credit=function()
		local m<const> = start(2,0x8080)
		local p<const>,q<const> = m.cup.pads[0],m.cup.pads[1]
		local a<const> = q.actor
		m.owner=a;a.has_ball=true;m.ball.flags=0xc001;m.ball.x=0x1a10<<16
		kick.launch(m,a,0,63,0x220000);controls.assign(q,m.players[13]);score.award(m,0x1600)
		assert(m.score.goals[1]==1 and q.goals==1 and q.total==1 and p.goals==0 and m.ball.released_by==q)
	end,
	taker_and_keeper_use_different_ports=function()
		local m<const> = start(2,0x8080)
		pk.begin(m,1)
		local p<const> = m.shootout
		local defender<const> = m.teams[0].goalkeeper
		local field_x<const>,field_y<const>,field_facing<const> = defender.fx,defender.fy,defender.facing
		assert(p.goalkeeper==defender and defender==m.players[11])
		assert(p.taker==m.cup.pads[1] and p.goalkeeper.penalty.controller==m.cup.pads[0])
		for i=1,229 do pk.advance(m,16,i) end -- includes the regulation-only 45-tick transition
		assert(not p.locked and p.power>0)
		pk.advance(m,0x1000,230);assert(p.locked)
		for i=231,299 do
			pk.advance(m,(4<<8),i)
			if p.flight_age>=12 then break end
		end
		assert(p.target==1 and p.goalkeeper.penalty.dive_direction<0)
		pk.advance(m,4,300);assert(p.goalkeeper.penalty.dive_direction==2)
		for tick=301,330 do pk.advance(m,4,tick) end
		assert(defender.penalty.x~=0x200<<16 and defender.fx==field_x and defender.fy==field_y and defender.facing==field_facing)
		pk.begin(m,0);assert(m.shootout.goalkeeper==m.teams[1].goalkeeper and m.shootout.goalkeeper==m.players[22])
		assert(m.shootout.taker==m.cup.pads[0] and m.shootout.goalkeeper.penalty.controller==m.cup.pads[1])
	end,
	away_port_pays_to_extend_a_versus_game=function()
		local m<const> = start(2,0x8080)
		while m.tick<300 do match.advance(m,0) end
		m.score.goals[1]=1;m.score.minutes=0;m.score.seconds=0
		match.advance(m,0)
		for i=1,167 do match.advance(m,0) end
		assert(m.result.scene==finish.offer)
		match.advance(m,0x4000);match.advance(m,0x8000)
		for i=1,202 do match.advance(m,0) end
		assert(m.phase==1 and not m.result and m.credits==0 and m.score.goals[1]==1)
		assert(m.score.minutes==1 and m.teams[0].count==0 and m.teams[1].count==1 and m.cup.side==1)
	end,
}}
