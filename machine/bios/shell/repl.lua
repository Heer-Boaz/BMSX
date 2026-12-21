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

-- A cartridge resolves require when it is compiled; a typed chunk has no such
-- pass. This reads the export of a module the running cartridge loaded, by the
-- same path the cartridge would name, never by its compiler slot name.
local require_loaded<const> = function(name)
	if type(name) ~= 'string' then
		error("require expects a module path such as 'cartlib/registry'", 2)
	end
	-- A module path never ends in .lua or holds a backslash, so normalizing
	-- leaves one unchanged and turns a file path into its module path.
	local path = string.gsub(name, '\\', '/')
	if string.lower(string.sub(path, -4)) == '.lua' then
		path = string.sub(path, 1, -5)
	end
	if getglobal('@module-initialized:' .. path) ~= true then
		error("module '" .. name .. "' is not loaded by the running cartridge", 2)
	end
	return getglobal((string.gsub(string.gsub(path, '[^%w_/]', '_'), '/', '__')))
end

-- Typed cartridge chunks read and write real globals; require is the one name
-- they see in addition, and it is not a cartridge global. A const binding is
-- never written, so the scope has no writer.
local cart_scope<const> = {
	names = { require = { available = true, is_const = true } },
	read = function()
		return require_loaded
	end,
}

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
		require = require_loaded,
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
	if context == 'session' then
		if environment == nil then
			environment = create_environment()
		end
		return evaluate(source, chunk_name, environment)
	end
	return evaluate(source, chunk_name, nil, cart_scope)
end

return repl
