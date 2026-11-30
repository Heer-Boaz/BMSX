local compiler<const> = require('compiler/compiler')
local linker<const> = require('compiler/linker')
local parser<const> = require('compiler/parser')

local load_compiler<const> = {}
local byte<const> = require('string/byte')
local isa<const> = require('bmsx/blua32')

local mode_accepts_text<const> = function(mode)
	if mode == nil then
		return true
	end
	for index = 1, #mode do
		if byte(mode, index) == 116 then
			return true
		end
	end
	return false
end

local create_root_closure<const> = function(const_pool, function_address)
	-- The RAM prototype captures the first incoming parameter pair.
	return blua32.closure(function_address)
end

function load_compiler.compile_chunk(chunk, chunk_name, environment, external_scope)
	local function_address<const>, const_pool<const> = linker.link(
		compiler.compile(
			chunk,
			chunk_name,
			isa.call_first_local,
			environment,
			external_scope
		)
	)
	return create_root_closure(const_pool, function_address)
end

function load_compiler.compile(source, chunk_name, mode, environment, external_scope)
	if not mode_accepts_text(mode) then
		error("attempt to load a text chunk (mode is '" .. mode .. "')")
	end
	chunk_name = chunk_name or '=(load)'
	local chunk<const> = parser.parse(source, chunk_name)
	return load_compiler.compile_chunk(chunk, chunk_name, environment, external_scope)
end

return load_compiler
