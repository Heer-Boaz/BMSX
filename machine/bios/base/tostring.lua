module<const>
local presentation<const> = __bmsx_presentation
local check_string<const> = __bmsx_checkstring

-- lbaselib.c luaB_tostring: luaL_tolstring, with __tostring and __name.
return function(value)
	local text<const>, detail<const> = presentation(value)
	if text == nil then return check_string((detail(value))) end
	if detail ~= nil then return detail .. ': ' .. text end
	return text
end
