require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local set<const> = require('game/set_piece')

-- Phase the field clock so the first kick lands on a multiple of 32.
-- Only the first kick can be interrupted, at either kind of restart.
local retake<const> = function(corner)
	local m<const> = field(cup.new(0x13,0,0),6,1,3,0)
	for i=1,250 do match.advance(m,0) end
	local ball<const> = m.ball
	if corner then
		ball.flags,ball.x,ball.y=0,0x1a08<<16,0x900<<16
		ball:resolve_boundaries(true)
		set.resolve_exit(m)
	else
		local offender<const>,victim<const> = m.players[3],m.players[15]
		offender.x,offender.y,victim.x,victim.y=0x800,0xe00,0x800,0xe00
		offender.screen_x,offender.screen_y=0,96
		m.referee.busy=false
		m.referee.x,m.referee.y,m.referee.facing=0x600<<16,0xe00<<16,0
		m.referee:judge_contact(offender,victim)
	end
	local award<const> = m.set_piece
	local x<const>,y<const>,side<const> = award.x,award.y,award.side
	local kicks<const> = ball.kicks
	local announced=false
	m.field_clock=corner and 0x941 or 0x94f
	for i=1,1800 do
		match.advance(m,0)
		if m:has_tag('lost_boot') then
			assert(ball.speed==0 and not m:has_tag('live_play'))
			if m.score.caption~=0 then announced=true end
		elseif announced and m.set_piece then
			assert(m.set_piece.side==side and m.set_piece.x==x and m.set_piece.y==y)
		elseif m:has_tag('live_play') then
			assert(announced and ball.kicks==kicks+2 and ball.speed>0)
			return
		end
	end
	error('retake did not return the ball to play')
end
return {kind='unit',phase_cycles={invasion=420000000,corner=190000000,free_kick=240000000},tests={
	invasion=function()
		local m<const> = field(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		m.cup.invader_rate,m.cup.invader_points=1,120
		local surprise
		m:on({event='invader_surprise',handler=function() surprise=m.tick+0x94e end})
		local official<const> = m.referee
		-- World corner, USA–France, from the field-entry seed.
		for tick=0x94e,0x120e do
			local stick<const> = tick<2606 and 0 or tick<2686 and 5 or tick<3366 and 4 or 0
			m:advance(stick)
			if tick==0xe1f then
				assert(official.x//65536==0xf0e and official.y//65536==0x1562,'interception')
			elseif tick==0xf5e then
				assert(surprise==tick and m.invader.x==0x1448,'surprise beside the referee')
				assert(official.x//65536==0x1292 and official.y//65536==0x1574,'end of pursuit')
			elseif tick==0x10b3 then
				assert(official.x//65536==0x1292,'referee still down')
			elseif tick==0x10b4 then
				assert(official.x//65536==0x120a,'referee back on his feet')
			elseif tick==0x120d then
				assert(not m:has_tag('live_play') and m.ball.speed==0,'premature corner')
			end
		end
		assert(m:has_tag('live_play') and m.ball.speed>0,'corner after the invasion')
		m.scene:dispose()
	end,
	corner=function() retake(true) end,
	free_kick=function() retake(false) end,
}}
