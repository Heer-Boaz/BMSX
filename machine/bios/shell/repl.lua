local load_chunk<const> = require('compiler/api').load
local protect<const> = __bmsx_pcall
local frame_bindings<const> = require('debug/frame')
local frame_count<const> = __bmsx_frame_count
local frame_header<const> = __bmsx_frame_header
local running<const> = __bmsx_coroutine_running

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

local evaluate_frame<const> = function(source, chunk_name, frame_index, names, thread)
	-- This function's frame: the frame of frame_count itself lies above it.
	local owner_frame<const> = frame_count(running()) - 2
	local scope<const> = frame_bindings.open(thread, frame_index, names, owner_frame)
	-- Forward the exact protected tuple without packing or copying values.
	local complete<const> = function(...)
		scope.close()
		return ...
	end
	if names ~= nil then
		return complete(evaluate(source, chunk_name, nil, scope))
	end
	local bindings<const> = create_environment()
	local _<const>, pc<const> = frame_header(thread, frame_index)
	bindings.pc = pc
	bindings.reg = scope.reg
	bindings.upvalue = scope.upvalue
	bindings.setreg = scope.setreg
	bindings.setupvalue = scope.setupvalue
	return complete(evaluate(source, chunk_name, bindings))
end

function repl.evaluate(source, chunk_name, context, frame_index, names, thread)
	if context == 'frame' then
		return evaluate_frame(source, chunk_name, frame_index, names, thread)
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

return repl
