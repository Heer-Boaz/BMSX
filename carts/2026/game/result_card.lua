local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local portrait<const> = require('game/score').portrait
local clips<const> = require('content/result_card')

local round_clear<const> = function()
	music.band.start(music.round_clear,*sample_sequence)
end
local voice<const> = function()
	sound.play(0x49)
end
local fade<const> = function()
	music.band.fade(*sample_sequence)
end

-- 1fc3c tests the selected member, not the live field controller. A
-- knocked-out port still has its own SCORE / FOUL / TOTAL task here.
local begin<const> = function(match)
	local f<const> = match.result
	f.panels={}
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 then
			local row<const> = #f.panels
			local lost<const> = pad.side~=match.cup.side and match.score.goals[pad.side]<=match.score.goals[match.cup.side]
			f.panels[row+1]={pad=pad,expression=lost and 'loss' or 'win'}
		end
	end
	match:on({event='round_clear',handler=round_clear})
	match.timelines:register('result_card',clips.results)
	match.timelines:play('result_card',#f.panels==1 and clips.solo or clips.pair)
end

local champion<const> = function(match)
	match:on({event='champion_voice',handler=voice})
	match:on({event='champion_fade',handler=fade})
	match.timelines:register('champion',clips.champion)
	match.timelines:play('champion')
end

local advance<const> = function(f,timelines)
	if timelines:advance('result_card').ended then return true end
	for i=1,#f.panels do
		local row<const> = f.panels[i]
		if row.face_on then
			portrait(timelines,row.pad,row.expression)
		elseif row.visible and timelines:get(row.pad.portrait_channel).playing then
			timelines:stop(row.pad.portrait_channel)
		end
	end
	return false
end

return {begin=begin,advance=advance,champion=champion}
