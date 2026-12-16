require('tests/football_world')
local match<const> = require('game/match')
local cabinet<const> = require('tests/cabinet_start')
local entry<const> = require('tests/treatment_entry')

local await_free_kick<const> = function(m)
	for i=1,2400 do
		match.advance(m,0)
		if m.score.caption==14 then return m end
	end
	error('no free kick after the card')
end

return {kind='unit',phase_cycles={next_round=406425600,recover=190000000,stretcher=190000000,injury_and_dismissal=190000000},tests={
	next_round=function()
		local first<const> = await_free_kick(entry.foul(18,false,21))
		assert(not first.players[21].sent_off)
		for i=1,900 do
			first:advance(0)
			if first:has_tag('live_play') then break end
		end
		assert(first:has_tag('live_play'))
		local session<const> = cabinet.playing(first)
		first.score.minutes,first.score.seconds,first.score.goals[0]=0,0,1
		for i=1,1650 do
			cabinet.step(session,0)
			if session.current~=first then break end
		end
		local second<const> = session.current
		assert(second.round==2)
		for i=1,330 do second:advance(0) end
		entry.knockdown(second,21,false)
		await_free_kick(second)
		assert(second.players[21].sent_off,'twentieth foul across two rounds')
		second.scene:dispose()
	end,
	recover=function()
		local m<const> = await_free_kick(entry.foul(18,false,21))
		assert(m.teams[1].outfield_count==10 and not m.players[21].sent_off)
	end,
	stretcher=function()
		local m<const> = await_free_kick(entry.foul(19,false,21))
		assert(m.teams[1].outfield_count==9 and m.players[21].sent_off)
		assert(m.teams[0].outfield_count==10 and not m.set_piece.taker.sent_off)
	end,
	injury_and_dismissal=function()
		local m<const> = await_free_kick(entry.foul(19,true,12))
		assert(m.teams[1].outfield_count==9 and m.teams[0].outfield_count==9)
		assert(not m.players[12].sent_off and not m.players[12].held_by)
	end,
}}
