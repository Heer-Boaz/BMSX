local cues<const> = require('audio/field_cues')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local score<const> = require('game/score')
local progression<const> = require('cartlib/progression')
local clips<const> = require('content/result_card')

local round_clear<const> = function()
	music.band.start(music.round_clear,*sample_sequence)
end
local voice<const> = function()
	sound.play(cues.champion)
end
local fade<const> = function()
	music.band.fade(*sample_sequence)
end

-- 1fc3c tests the selected member, not the live field controller. A
-- knocked-out port still has its own SCORE / FOUL / TOTAL task here.
local begin<const> = function(match)
	local card<const> = match.result
	card.panels={}
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 then
			local row<const> = #card.panels
			local lost<const> = pad.side~=match.cup.side and match.score.goals[pad.side]<=match.score.goals[match.cup.side]
			card.panels[row+1]={pad=pad,expression=lost and 'loss' or 'win'}
		end
	end
	match.timelines:play('result_card', #card.panels == 1 and clips.solo or clips.pair)
end

local register_states<const> = function(states)
	states.qualified = {
		entering_state = begin,
		listen = { round_clear = round_clear },
		timelines = {
			result_card = {
				def = clips.results,
				autoplay = false,
				on_finished = function(self)
					self:emit('cup.qualified', self)
					if progression.get(self, 'champion') then return '/champion' end
					return '/opponent_select'
				end,
			},
		},
		update = function(self)
			local card<const>, timelines<const> = self.result, self.timelines
			timelines:advance('result_card')
			for i = 1, #card.panels do
				local row<const> = card.panels[i]
				if row.face_on then
					score.portrait(timelines, row.pad, row.expression)
				elseif row.visible and timelines:get(row.pad.portrait_channel).playing then
					timelines:stop(row.pad.portrait_channel)
				end
			end
			if card.reveal < 224 then score.flags(self.score) end
		end,
	}
	states.champion = {
		listen = {
			champion_voice = voice,
			champion_fade = fade,
		},
		timelines = {
			champion = { def = clips.champion, on_finished = '/credits_roll' },
		},
		update = function(self)
			self.timelines:advance('champion')
		end,
		exiting_state = music.band.stop,
	}
end

return { register_states = register_states }
