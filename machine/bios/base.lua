local select_args<const> = __bmsx_select
local raise<const> = __bmsx_error
local console<const> = require('tty/console')

local numeric_parse<const> = require('number/parse')

local next_entry<const> = __bmsx_next
local metafield<const> = __bmsx_metafield
local value_type<const> = __bmsx_type
local running<const> = __bmsx_coroutine_running
local frame_count<const> = __bmsx_frame_count
local frame_header<const> = __bmsx_frame_header
local string_from_bytes<const> = __bmsx_string_from_bytes
local presentation<const> = __bmsx_presentation
local check_string<const> = __bmsx_checkstring
local lines<const> = require('debug/lines')
local scopes<const> = require('debug/scopes')

local system_execution_domain<const> = 0xffffffff

-- The base library (Lua 5.5 §6.1): globals the BIOS defines and never assigns.
global<const> next, type, setmetatable, getmetatable, rawget, rawset, getglobal, setglobal,
	select, pcall, xpcall, rawequal, rawlen
	= next_entry, value_type, __bmsx_setmetatable, __bmsx_getmetatable, __bmsx_rawget, __bmsx_rawset,
	__bmsx_getglobal, __bmsx_setglobal, select_args, __bmsx_pcall, __bmsx_xpcall, __bmsx_rawequal, __bmsx_rawlen


-- lbaselib.c luaB_error: a String message gets the position of the function
-- at level (1, its caller, by default) unless the level is 0 (luaL_where).
-- The walk stays in this body: a call would add a frame.
global<const> error = function(message, level)
	if level == nil then
		level = 1
	else
		level = numeric_parse.checkinteger(level)
	end
	if level <= 0 or value_type(message) ~= 'string' then
		raise(message)
	end
	local thread<const> = running()
	local index = frame_count(thread) - 1
	-- An inlined call has no frame of its own, and Lua counts it as a level all
	-- the same: inner is the depth of inlined calls open where frame index
	-- stands, depth the one the walk has reached.
	local inner = 0
	local depth = 0
	-- Lua's C functions have no current line. A pcall or xpcall target sits
	-- on such a function, and the BIOS is Lua's C library.
	local protected_caller = false
	while level > 0 and index >= 0 do
		if depth > 0 then
			depth = depth - 1
		else
			local entered = true
			if protected_caller then
				protected_caller = false
				index = index - 1
			else
				local _<const>, _<const>, _<const>, _<const>, _<const>, _<const>, protected<const> = frame_header(thread, index)
				protected_caller = protected
				entered = not protected
				if entered then
					index = index - 1
				end
			end
			if entered and index >= 0 then
				local function_address<const>, _<const>, _<const>, _<const>, domain<const> = frame_header(thread, index)
				local _<const>, _<const>, call_site<const> = frame_header(thread, index + 1)
				local rom_base<const> = lines.rom_base(domain, call_site)
				inner = 0
				if rom_base ~= nil then
					inner = scopes.inline_depth(rom_base, function_address, call_site)
				end
				depth = inner
			end
		end
		level = level - 1
	end
	if protected_caller or index < 0 then
		raise(message)
	end
	local function_address<const>, _<const>, _<const>, _<const>, domain<const> = frame_header(thread, index)
	if domain == system_execution_domain then
		raise(message)
	end
	local _<const>, _<const>, call_site<const> = frame_header(thread, index + 1)
	local path_address, path_bytes, line
	if depth == inner then
		path_address, path_bytes, line = lines.find(domain, call_site)
	else
		-- Where the call one depth in was inlined.
		local rom_base<const> = lines.rom_base(domain, call_site)
		path_address, path_bytes, line = lines.at(rom_base, scopes.inline_call(rom_base, function_address, call_site, depth + 1))
	end
	if path_address == nil then
		raise(message)
	end
	raise(string_from_bytes(path_address, path_bytes) .. ':' .. line .. ': ' .. message)
end

global<const> assert = function(condition, ...)
	if condition then
		return condition, ...
	end
	if select_args('#', ...) > 0 then
		raise((select_args(1, ...)))
	end
	raise('assertion failed!')
end


local stringify<const> = function(...)
	local text<const>, detail<const> = presentation(...)
	if text == nil then return check_string((detail((...)))) end
	if detail ~= nil then return detail .. ': ' .. text end
	return text
end

global<const> tostring = stringify


global<const> tonumber = function(...)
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


global<const> print = function(...)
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


global<const> ipairs = function(...)
	if select_args('#', ...) == 0 then raise("bad argument #1 to 'ipairs' (value expected)") end
	return ipairs_iterator, (...), 0
end


global<const> pairs = function(...)
	local method<const> = metafield('__pairs', ...)
	local target<const> = (...)
	if method == nil then return next_entry, target, nil, nil end
	local iterator<const>, state<const>, key<const>, closing<const> = method(target)
	return iterator, state, key, closing
end

return { tostring = stringify }
