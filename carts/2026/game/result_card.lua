local aem<const> = require('cartlib/aem')
local portrait<const> = require('game/captain_portrait')
local score<const> = require('game/score')
local progression<const> = require('cartlib/progression')
local clips<const> = require('content/result_card')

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
	return #card.panels == 1 and clips.solo or clips.pair
end

local register_states<const> = function(states)
	states.qualified = {
		timelines = {
			result_card = {
				def = clips.results,
				play_options = begin,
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
					portrait.update(timelines, row.pad, row.expression)
				elseif row.visible then
					portrait.update(timelines, row.pad, 'idle')
				end
			end
			if card.reveal < 224 then score.flags(self.score) end
		end,
	}
	states.champion = {
		timelines = {
			champion = { def = clips.champion, on_finished = '/credits_roll' },
		},
		update = function(self)
			self.timelines:advance('champion')
		end,
		exiting_state = function() aem.stop('music') end,
	}
end

return { register_states = register_states }
