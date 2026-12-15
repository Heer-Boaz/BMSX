local expressions<const> = require('content/captain_reactions')

-- A seat retains its captain when control passes to another footballer.
-- Admit only that member's programs, including for a mid-match join.
local bind<const> = function(timelines, pad)
	local channel<const> = pad.portrait_channel
	for _, members in pairs(expressions) do
		timelines:register(channel, members[pad.member])
	end
	pad.portrait = pad.member
	pad.portrait_play.def = nil
end

local update<const> = function(timelines, pad, expression, card)
	local play<const> = pad.portrait_play
	local channel<const> = pad.portrait_channel
	if expression == 'idle' then
		if play.def then
			timelines:stop(channel)
			play.def = nil
			pad.portrait = pad.member
		end
		return
	end
	local definition<const> = expressions[expression][pad.member]
	-- A winning kick and the result card can use the same strip back to back.
	local from_start<const> = not card
	if play.def == definition and play.snap_to_start == from_start then
		timelines:advance(channel)
	else
		play.def = definition
		play.snap_to_start = from_start
		timelines:play(channel, play)
		if card then timelines:seek(channel, definition.card_frame) end
	end
end

return { bind = bind, update = update }
