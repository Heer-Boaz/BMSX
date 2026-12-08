-- string.format runs as one primitive. It stops before a %s value whose
-- metatable has __tostring; the wrapper calls that method and resumes the
-- primitive after it with the text produced so far.
local put_format<const> = __bmsx_string_format

local format<const> = function(template, ...)
	local result, method, value, position, index = put_format(template, nil, nil, nil, nil, ...)
	while method do
		result, method, value, position, index = put_format(template, position, index, result, (method(value)), ...)
	end
	return result
end

return { format = format }
