-- Complementary interpreter coverage, not a game-performance workload.
local function pack(...) return {...} end
local function at(row, i) return row[i] end
local function counter()
	local n = 0
	return function(v) n = n + v; return n end
end
local keys = {"b", "cc"}
return function()
	local missing_key, missing_event
	local row, bump = pack(3, 5, 7), counter()
	row.at = at
	local sum = 0
	for i = 1, 16 do
		local a = row:at(i % 3 + 1)
		local b = (a - i) * 2
		row.shifted = a >> 1
		local c = ((a << 2) | i) ~ row.shifted
		c = (~c) & 31
		local left, right = keys[i % 2 + 1], keys[(i + 1) % 2 + 1]
		local str = left .. right
		local longer = left .. right .. str
		local ordered = a < i
		row.flip = not ordered
		if row.flip and i <= a then b = -b end
		row[2] = (b / 2 + a ^ 2) % 17
		trace_opcode_result = bump(c) + #longer
		sum = sum + trace_opcode_result
	end
	return (missing_key or missing_event or sum)
end
