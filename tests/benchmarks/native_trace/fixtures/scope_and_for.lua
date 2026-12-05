-- Lua 5.5 iterator closing value (a feature the pinned LuaJIT predates).
-- Reuse the same sites with an empty scope, a real close and an invalid value.
local function once(_, control)
	if control == nil then return 7 end
end
local function run_scope(value)
	local escaped
	for k in once, nil, nil, value do
		escaped = function() return k end
		break
	end
	return escaped()
end
local function sum(first, limit, step)
	local n = 0
	for i = first, limit, step do n = n + i end
	return n
end
return function()
	local closed = 0
	local mt = { __close = function(self, err)
		if err == nil then closed = closed + self.amount end
	end }
	local resource = setmetatable({ amount = 3 }, mt)
	local total = 0
	for i = 1, 96 do total = total + run_scope(nil) + run_scope(false) + run_scope(resource) end
	if closed ~= 288 or pcall(run_scope, 5) or pcall(sum, 1, 3, 0) then return -1 end
	if sum(1, '4', 1) ~= 10 or sum('2.5', 1, -0.5) ~= 7 or sum(8, 2, 1) ~= 0 then return -2 end
	return total + closed
end
