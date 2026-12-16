module<const>
local compiler<const> = require('compiler/compiler')
local parser<const> = require('compiler/parser')

local load_compiler<const> = {}
local byte<const> = __bmsx_string_byte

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

load_compiler.compile_chunk = compiler.compile

function load_compiler.compile(source, chunk_name, mode, environment, external_scope)
	if not mode_accepts_text(mode) then
		error("attempt to load a text chunk (mode is '" .. mode .. "')")
	end
	chunk_name = chunk_name or '=(load)'
	return compiler.compile(parser.parse(source, chunk_name), chunk_name, environment, external_scope)
end

return load_compiler
