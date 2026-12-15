module<const>
local parse<const> = {}
local integer_value<const> = __bmsx_tointeger
local fail<const> = __bmsx_error

-- The scanner shared with FORPREP reads guest string bytes directly.
parse.number = __bmsx_tonumber

function parse.checkinteger(value)
	local n<const> = integer_value(value)
	if n == nil then fail('integer expected') end
	return n
end

return parse
