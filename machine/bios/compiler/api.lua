module<const>
local load_compiler<const> = require('compiler/load')
local pcall<const> = __bmsx_pcall

local compiler_api<const> = {
	compile_syntax = load_compiler.compile_chunk,
	function_builder = require('compiler/function_builder'),
	syntax_factory = require('compiler/syntax_factory'),
}

function compiler_api.load(source, chunk_name, mode, environment, external_scope)
	local ok<const>, result<const> = pcall(
		load_compiler.compile,
		source,
		chunk_name,
		mode,
		environment,
		external_scope
	)
	if ok then
		return result
	end
	return nil, result
end

return compiler_api
