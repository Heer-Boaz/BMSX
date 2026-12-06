local function empty() return {} end

local function populate(factory, a, b)
	local t = factory()
	t.first = a
	t.first = b
	t.second = a
	t.first = t.first + 1
	return t
end

return function()
	local t = populate(empty, 7, 10)
	return t.first * 10 + t.second
end
