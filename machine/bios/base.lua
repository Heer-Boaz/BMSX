local select_args<const> = __bmsx_select
local raise<const> = __bmsx_error
local console<const> = require('tty/console')

local numeric_parse<const> = require('number/parse')

local next_entry<const> = __bmsx_next
local metafield<const> = __bmsx_metafield

next = next_entry
type = __bmsx_type
setmetatable = __bmsx_setmetatable
getmetatable = __bmsx_getmetatable
rawget = __bmsx_rawget
rawset = __bmsx_rawset
getglobal = __bmsx_getglobal
setglobal = __bmsx_setglobal
select = select_args
error = raise
pcall = __bmsx_pcall
xpcall = __bmsx_xpcall


assert = function(condition, ...)
	if condition then
		return condition, ...
	end
	if select_args('#', ...) > 0 then
		raise((select_args(1, ...)))
	end
	raise('assertion failed!')
end


rawequal = __bmsx_rawequal
rawlen = __bmsx_rawlen


local presentation<const> = __bmsx_presentation
local check_string<const> = __bmsx_checkstring
local stringify<const> = function(...)
	local text<const>, detail<const> = presentation(...)
	if text == nil then return check_string((detail((...)))) end
	if detail ~= nil then return detail .. ': ' .. text end
	return text
end

tostring = stringify


tonumber = function(...)
	local value<const>, base<const> = ...
	local value_type<const> = type(value)
	if base == nil then
		if value_type == 'number' then
			return value
		end
		if value_type ~= 'string' then
			if value == nil and select_args('#', ...) == 0 then raise("bad argument #1 to 'tonumber' (value expected)") end
			return nil
		end
		return numeric_parse.number(value)
	end
	if value_type ~= 'string' then
		error('bad argument #1 to tonumber (string expected)')
	end
	local integer_base<const> = base // 1
	if integer_base ~= base then
		error('bad argument #2 to tonumber (integer expected)')
	end
	if integer_base < 2 or integer_base > 36 then
		error('bad argument #2 to tonumber (base out of range)')
	end
	return numeric_parse.based_integer(value, integer_base & -1)
end


print = function(...)
	local count<const> = select_args('#', ...)
	for value_index = 1, count do
		if value_index > 1 then
			console.write('\t')
		end
		local text<const> = stringify((select_args(value_index, ...)))
		console.write(text)
	end
	console.end_line()
end



local ipairs_iterator<const> = function(target, index)
	local next_index<const> = index + 1
	local value<const> = target[next_index]
	if value == nil then
		return nil
	end
	return next_index, value
end


ipairs = function(...)
	if select_args('#', ...) == 0 then raise("bad argument #1 to 'ipairs' (value expected)") end
	return ipairs_iterator, (...), 0
end


pairs = function(...)
	local method<const> = metafield('__pairs', ...)
	local target<const> = (...)
	if method == nil then return next_entry, target, nil, nil end
	local iterator<const>, state<const>, key<const>, closing<const> = method(target)
	return iterator, state, key, closing
end

return { tostring = stringify }
