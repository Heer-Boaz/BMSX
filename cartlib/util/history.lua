-- The records of the last updates, for who looks back: an opponent who reacts
-- late, a companion who walks the same path, an afterimage. The records are made
-- once and come round again, so take over what has to last longer.

local history<const> = {}
history.__index = history

-- `make` gives one record as it is before anything has happened.
function history.new(length, make)
	local self<const> = setmetatable({ length = length, newest = length }, history)
	for index = 1, length do self[index] = make() end
	return self
end

-- Gives the oldest record, to be filled in as the newest one.
function history:advance()
	local newest<const> = self.newest % self.length + 1
	self.newest = newest
	return self[newest]
end

-- The record of so many updates ago: 0 is the newest, `length - 1` the oldest.
function history:ago(updates)
	return self[(self.newest - updates - 1) % self.length + 1]
end

return history
