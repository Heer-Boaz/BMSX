local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local start<const> = require('tests/cabinet_start').start
local entry<const> = require('tests/treatment_entry')

local show<const> = function(t,red)
	start(t,true)
	t:wait_until('live field',function() return tournament.current:has_tag('live_play') end,460)
	local m<const> = entry.foul(19,red,21,t)
	tournament.current.scene:dispose()
	tournament.current=m
	local victim<const> = m.players[21]
	t:wait_until('card',function() return m.score.caption==(red and 12 or 11) end,280)
	t:wait_until('medical music',function() return aem.current('music',assets.audio_treatment)~=nil end,620)
	t:wait_ticks(300)
	t:capture('medical team')
	t:wait_until('on stretcher',function() return victim.held_by~=nil end,850)
	t:wait_ticks(45)
	t:capture('pickup')
	t:wait_ticks(90)
	t:capture('carried off')
	t:wait_until('free kick',function() return m.score.caption==14 end,1600)
	assert(victim.sent_off and m.teams[1].outfield_count==9)
	assert(not aem.current('music',assets.audio_treatment))
	t:capture('restart')
end
return {kind='integration',tests={
	yellow=function(t) show(t,false) end,
	red=function(t) show(t,true) end,
}}
