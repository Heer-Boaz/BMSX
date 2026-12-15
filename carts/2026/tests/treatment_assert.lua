require('tests/football_world')
local match<const> = require('game/match')
local entry<const> = require('tests/treatment_entry')

local foul<const> = function(count,red,slot)
	local m<const> = entry.foul(count,red,slot)
	for i=1,2400 do
		match.advance(m,0)
		if m.score.caption==14 then return m end
	end
	error('no free kick after the card')
end

return {kind='unit',phase_cycles={recover=190000000,stretcher=190000000,injury_and_dismissal=190000000},tests={
	recover=function()
		local m<const> = foul(18,false,21)
		assert(m.teams[1].outfield_count==10 and not m.players[21].sent_off)
	end,
	stretcher=function()
		local m<const> = foul(19,false,21)
		assert(m.teams[1].outfield_count==9 and m.players[21].sent_off)
		assert(m.teams[0].outfield_count==10 and not m.set_piece.taker.sent_off)
	end,
	injury_and_dismissal=function()
		local m<const> = foul(19,true,12)
		assert(m.teams[1].outfield_count==9 and m.teams[0].outfield_count==9)
		assert(not m.players[12].sent_off and not m.players[12].held_by)
	end,
}}
