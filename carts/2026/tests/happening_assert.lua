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
		m:award_foul(offender,victim,0)
	end
	local award<const> = m.set_piece
	local x<const>,y<const>,side<const> = award.x,award.y,award.side
	local kicks<const> = ball.kicks
	local announced=false
	m.field_clock=corner and 0x941 or 0x944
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
return {kind='unit',phase_cycles={corner=190000000,free_kick=240000000},tests={
	corner=function() retake(true) end,
	free_kick=function() retake(false) end,
}}
