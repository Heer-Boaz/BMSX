-- The chances of what comes next, from what came before: the next attack of an opponent, the
-- door that a thief takes, whether a trick works on somebody. It says what is likely to come,
-- not when, and leaves to the asker what to do about it.
--
-- A `situation` is a list from general to specific, such as `{ 'night', 'raining' }`. The model
-- counts what happened in general, at night, and on a rainy night. Each of these starts from the
-- answer of the one before it and moves away from it as it has more to go by. So a chance is
-- never surer than the observations allow, and a new situation is no blank page.

local prediction<const> = {}
prediction.__index = prediction

-- The more general answer counts for this many observations, for each kind of event that the
-- situation has shown: where everything happens it takes long to know what is usual.
local caution<const> = 4

local new_counts<const> = function(events)
	local counts<const> = {}
	for index = 1, #events do counts[events[index]] = 0 end
	return { counts = counts, narrower = {} }
end

-- `events` is all that can happen; at first everything is as likely. With each observation in a
-- situation the older ones there count for `retention` of what they did: with 0.9 for half
-- after 6.6 observations, and with 1 nothing is ever forgotten.
function prediction.new(events, retention)
	return setmetatable({ events = events, retention = retention, chances = {} }, prediction)
end

local count<const> = function(self, situation, event)
	local events<const>, retention<const>, counts<const> = self.events, self.retention, situation.counts
	for index = 1, #events do
		local other<const> = events[index]
		counts[other] = counts[other] * retention
	end
	counts[event] = counts[event] + 1
end

function prediction:observe(situation, event)
	local known = self.everything
	if known == nil then
		known = new_counts(self.events)
		self.everything = known
	end
	count(self, known, event)
	for index = 1, #situation do
		local narrower<const>, part<const> = known.narrower, situation[index]
		known = narrower[part]
		if known == nil then
			known = new_counts(self.events)
			narrower[part] = known
		end
		count(self, known, event)
	end
end

-- Gives the chance of each event, together 1. The next call fills the same table again.
function prediction:expect(situation)
	local events<const>, chances<const> = self.events, self.chances
	for index = 1, #events do chances[events[index]] = 1 / #events end
	local known, depth = self.everything, 0
	while known do
		local counts<const> = known.counts
		local total, kinds = 0, 0
		for index = 1, #events do
			local seen<const> = counts[events[index]]
			total, kinds = total + seen, kinds + math.min(seen, 1)
		end
		local borrowed<const> = caution * kinds
		for index = 1, #events do
			local event<const> = events[index]
			chances[event] = (counts[event] + borrowed * chances[event]) / (total + borrowed)
		end
		depth = depth + 1
		known = depth <= #situation and known.narrower[situation[depth]]
	end
	return chances
end

return prediction
