-- A list that keeps the best in front: places to hide, targets, doors to try. The asker leaves out
-- what will not do and says what the others are worth. What takes long to find out can then wait: ask
-- it from the first on, until one answers well.

local ranking<const> = {}
ranking.__index = ranking

function ranking.new()
	return setmetatable({ count = 0, worths = {} }, ranking)
end

function ranking:clear()
	self.count = 0
end

-- Of equals, the first that was added stays in front.
function ranking:add(candidate, worth)
	local worths<const> = self.worths
	local place = self.count + 1
	self.count = place
	while place > 1 and worths[place - 1] < worth do
		self[place], worths[place] = self[place - 1], worths[place - 1]
		place = place - 1
	end
	self[place], worths[place] = candidate, worth
end

return ranking
