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
local stringify<const> = __bmsx_tostring
local lines<const> = require('debug/lines')

local system_execution_domain<const> = 0xffffffff

-- The fast functions transfer here only when an operation can call Lua.
-- Ordinary frames let these methods yield and resume.
__ff_min = function(...)
	local count<const> = select_args('#', ...)
	if count == 0 then raise('min expects at least one argument.') end
	local result = ...
	for index = 2, count do
		local value<const> = select_args(index, ...)
		if value < result then result = value end
	end
	return result
end

__ff_max = function(...)
	local count<const> = select_args('#', ...)
	if count == 0 then raise('max expects at least one argument.') end
	local result = ...
	for index = 2, count do
		local value<const> = select_args(index, ...)
		if value > result then result = value end
	end
	return result
end

__ff_pairs = function(target)
	local method<const> = metafield('__pairs', target)
	if method == nil then return next_entry, target, nil, nil end
	local iterator<const>, state<const>, key<const>, closing<const> = method(target)
	return iterator, state, key, closing
end

__ff_ipairs_aux = function(target, index)
	local next_index<const> = numeric_parse.checkinteger(index) + 1
	local value<const> = target[next_index]
	if value == nil then return nil end
	return next_index, value
end

__ff_tostring = require('base/tostring')

-- A thread starting at a builtin needs a return PC even when that
-- builtin yields. All such threads share this ROM entry.
__ff_coroutine_entry = function(fn, ...)
	return fn(...)
end

-- lj_ffh_coroutine_wrap_err, with luaB_auxwrap's close on failure.
local close_thread<const> = require('coroutine').close
__ff_coroutine_wrap_err = function(thread)
	local _<const>, failure<const> = close_thread(thread)
	raise(failure)
end

-- The base library (Lua 5.5 §6.1): globals the BIOS defines and never assigns.
global<const> next, type, setmetatable, getmetatable, rawget, rawset, getglobal, setglobal,
	select, pcall, xpcall, rawequal, rawlen, assert, tostring, tonumber, pairs, ipairs
	= next_entry, value_type, __bmsx_setmetatable, __bmsx_getmetatable, __bmsx_rawget, __bmsx_rawset,
	__bmsx_getglobal, __bmsx_setglobal, select_args, __bmsx_pcall, __bmsx_xpcall, __bmsx_rawequal, __bmsx_rawlen,
	__bmsx_assert, stringify, __bmsx_tonumber, __bmsx_pairs, __bmsx_ipairs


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
	local directory, record, domain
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
				local _<const>, _<const>, _<const>, _<const>, owner<const> = frame_header(thread, index)
				local _<const>, _<const>, call_site<const> = frame_header(thread, index + 1)
				domain = owner
				directory, record, inner = lines.lookup(domain, call_site)
				depth = inner
			end
		end
		level = level - 1
	end
	if protected_caller or index < 0 then
		raise(message)
	end
	if domain == system_execution_domain then
		raise(message)
	end
	local path_address<const>, path_bytes<const>, line<const> = lines.position(directory, record, depth, inner)
	if path_address == nil then
		raise(message)
	end
	raise(string_from_bytes(path_address, path_bytes) .. ':' .. line .. ': ' .. message)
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
