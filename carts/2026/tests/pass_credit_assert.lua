require('tests/football_world')
local assets<const> = require('bmsx/assets')
local captains<const> = require('content/portraits').captains
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local deliver<const> = require('game/kick').pass_to

-- Same three fixtures as capture_match.py --route pass --pass-fixture.
-- The flight, goal decision, credit and camera all run in BLua32.
local opening<const> = function(season)
	local m<const> = field_entry(season,6,1,3,0)
	while m.tick+m.field_clock<0xa66 do match.advance(m,m.tick+m.field_clock>=0xa65 and 8 or 0) end
	assert(m.cup.pads[0].actor==m.players[1] and m.owner==m.cup.pads[0].actor and m.owner.has_ball)
	return m
end
local goal<const> = function(own)
	local m<const> = opening(cup.new(0x13,0,0))
	local a<const>,b<const>,s<const> = m.owner,m.ball,m.score
	b.x=((own and 0x19e0 or -0x19e0)<<16)|(b.x&65535)
	b.y=(0xc20<<16)|(b.y&65535);b.z=b.z&65535
	deliver(m,a,own and 0x1c00 or -0x1c00,0xc20,35)
	match.advance(m,0)
	assert(m.owner==a and b.flags==0x3880 and b.speed==35 and b.vz==0xa9000)
	assert(b.x//65536==(own and 0x1a03 or -0x1a03) and b.y//65536==0xc20 and b.z//65536==10)
	assert(s.goals[0]==(own and 0 or 1) and s.goals[1]==(own and 1 or 0))
	assert(a.goals==(own and 0 or 1) and m.cup.pads[0].goals==a.goals)
	for i=1,32 do match.advance(m,0) end
	local pad<const> = m.cup.pads[0]
	assert(captains[pad.portrait]==(own and assets.image_captain_0_idle_addr or assets.image_captain_0_win_0_addr))
	for i=33,96 do match.advance(m,0) end
	assert(m.tracking.locked and m.tracking.lock==a)
	if own then
		assert(m.restart.active and s.zoom==-1 and a.graphic>=0x2d1 and a.graphic<=0x2e0)
	else
		assert(m.restart.active and s.zoom~=-1 and (a.graphic<0x2d1 or a.graphic>0x2e0))
	end
	repeat match.advance(m,0) until s.large
	assert(s.info.issue==(own and 0 or 1) and (s.info.name==nil)==own)
	if not own then assert(s.info.goals==1 and s.info.shirt==11 and s.info.fouls==0) end
end

return {kind='unit',tests={
	two_goal_lead=function()
		local season<const> = cup.new(0x13,0,0)
		local home<const>,away<const> = season.pads[0],season.pads[1]
		away.side,away.member=1,7
		local m<const> = opening(season)
		m.score.goals[0]=1
		m.ball.x,m.ball.y,m.ball.z=-0x19e0<<16,0xc20<<16,0
		deliver(m,m.owner,-0x1c00,0xc20,35)
		for i=1,33 do match.advance(m,0) end
		assert(m.score.goals[0]==2)
		assert(captains[home.portrait]==assets.image_captain_0_cheer_0_addr)
		assert(captains[away.portrait]==assets.image_captain_7_loss_0_addr)
		for i=1,10 do match.advance(m,0) end
		assert(captains[home.portrait]==assets.image_captain_0_cheer_1_addr)
		for i=1,6 do match.advance(m,0) end
		assert(captains[home.portrait]==assets.image_captain_0_cheer_2_addr)
	end,
	pass_into_opposing_goal=function() goal(false) end,
	pass_into_own_goal=function() goal(true) end,
	opponent_wins_before_pass_release=function()
		local m<const> = opening(cup.new(0x13,0,0))
		local a<const>,v<const>,b<const> = m.owner,m.players[12],m.ball
		a.has_ball=false;v.has_ball=true;m.owner=v;b.flags=0xc001
		local speed<const>,h<const>,vz<const>,kicks<const> = b.speed,b.heading,b.vz,b.kicks
		local tx<const>,ty<const>,left<const>,credit<const> = b.land_x,b.land_y,b.land_ticks,b.released_by
		deliver(m,a,-0x1c00,0xc20,35)
		assert(m.owner==v and v.has_ball and b.flags==0xc001 and b.kicks==kicks)
		assert(b.speed==speed and b.heading==h and b.vz==vz)
		assert(b.land_x==tx and b.land_y==ty and b.land_ticks==left and b.released_by==credit)
	end,
}}
