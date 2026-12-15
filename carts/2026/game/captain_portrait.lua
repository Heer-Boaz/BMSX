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

local update<const> = function(timelines, pad, expression)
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
	if play.def == definition then
		timelines:advance(channel)
	else
		play.def = definition
		timelines:play(channel, play)
	end
end

return { bind = bind, update = update }
