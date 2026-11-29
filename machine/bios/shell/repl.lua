local entries<const> = require('bmsx/startup')
local layout<const> = require('kernel/gc_runtime_layout')
local load_chunk<const> = require('compiler/api').load
local protect<const> = blua32.code_function(entries.protected_call)
local frame_bindings<const> = require('debug/frame')
local char<const> = require('string/char')
local suffix<const> = select

-- A firmware-owned Lua session. Its environment is ordinary saved guest state,
-- not a copy of the CPU's global registerfile or of a stopped stack frame.
local repl<const> = {}
local environment

local create_environment<const> = function()
	local value<const> = {
		assert = assert, error = error, pcall = pcall, xpcall = xpcall,
		type = type, tostring = tostring, tonumber = tonumber, print = print,
		next = next, pairs = pairs, ipairs = ipairs, select = select,
		rawget = rawget, rawset = rawset, rawequal = rawequal,
		getglobal = getglobal, setglobal = setglobal,
		getmetatable = getmetatable, setmetatable = setmetatable,
		table = table, string = string, math = math, os = os,
		coroutine = coroutine, lua_compiler = lua_compiler,
	}
	-- Unlike the public BIOS loader, a session loader has an implicit environment.
	value.load = function(source, chunk_name, mode, explicit_environment)
		if explicit_environment == nil then
			explicit_environment = value
		end
		return load_chunk(source, chunk_name, mode, explicit_environment)
	end
	return value
end

local evaluate<const> = function(source, chunk_name, bindings, external_scope)
	-- Lua's interactive loader tries an expression before a statement. Neither
	-- attempt executes input; only the successfully compiled chunk is called.
	local chunk, message = load_chunk('return ' .. source, chunk_name, 't', bindings, external_scope)
	if chunk == nil then
		chunk, message = load_chunk(source, chunk_name, 't', bindings, external_scope)
	end
	if chunk == nil then
		return false, message
	end
	return protect(chunk)
end

local evaluate_frame<const> = function(source, chunk_name, frame_index, names)
	local current_thread<const>: *addr = layout.current_thread_address
	local context<const>: *new_thread_record = *current_thread
	local owner_frame<const> = (context.frame_depth & 0x3ffff) - 1
	local scope<const> = frame_bindings.open(frame_index, names, owner_frame)
	-- Forward the exact protected tuple without packing or copying values.
	local complete<const> = function(...)
		scope.close()
		return ...
	end
	return complete(evaluate(source, chunk_name, nil, scope))
end

-- An admission owner supplies a pinned activation, not a host-built namespace.
function repl.evaluate_frame(source, chunk_name, frame_index, inline_depth)
	local names<const>, message<const> = frame_bindings.resolve(frame_index, inline_depth)
	if names == nil then
		return false, message
	end
	return evaluate_frame(source, chunk_name, frame_index, names)
end

function repl.evaluate(source, chunk_name, context, frame_index, names)
	if context == 'frame' then
		return evaluate_frame(source, chunk_name, frame_index, names)
	end
	local bindings
	if context == 'session' then
		if environment == nil then
			environment = create_environment()
		end
		bindings = environment
	end
	return evaluate(source, chunk_name, bindings)
end

-- A byte-oriented caller can provide its program as ordinary arguments,
-- without first allocating a String or sharing a writable memory range.
function repl.evaluate_bytes(sequence, session, frame_index, inline_depth, ...)
	local source<const> = char(...)
	local chunk_name<const> = '=evaluation:' .. sequence
	if frame_index ~= nil then
		return repl.evaluate_frame(source, chunk_name, frame_index, inline_depth)
	end
	return repl.evaluate(source, chunk_name, session and 'session' or 'cart')
end

-- Compile a Function-producing chunk and call its result. The input Values
-- stay in the caller's window through compilation and execution; the source
-- bytes follow them and a fixed-parameter Function ignores that tail.
function repl.invoke_bytes(first_byte, ...)
	local source<const> = char(suffix(first_byte, ...))
	local chunk<const> = assert(load_chunk(source, '=(call)', 't'))
	local invoke<const> = chunk()
	return invoke(...)
end

return repl
