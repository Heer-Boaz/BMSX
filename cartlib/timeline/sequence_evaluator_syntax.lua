module<const>

-- Each width has one shared runner. The caller retains the active snapshot;
-- a membership change never allocates a closure.
local syntax_factory<const> = lua_compiler.syntax_factory

local sequence_evaluator_syntax<const> = {}
local block<const> = syntax_factory.block
local generated_symbol<const> = syntax_factory.generated_symbol
local numeric_literal<const> = syntax_factory.number_literal
local member_expression<const> = syntax_factory.member_expression
local index_expression<const> = syntax_factory.index_expression
local call_expression<const> = syntax_factory.call_expression
local function_expression<const> = syntax_factory.function_expression
local local_statement<const> = syntax_factory.local_statement
local call_statement<const> = syntax_factory.call_statement
local return_statement<const> = syntax_factory.return_statement

local symbol_entries<const> = generated_symbol('entries')
local symbol_owner<const> = generated_symbol('owner')
local symbol_previous_time_ms<const> = generated_symbol('previous_time_ms')
local symbol_time_ms<const> = generated_symbol('time_ms')

function sequence_evaluator_syntax.build_active_runner(count)
	local runner_body<const> = {}
	for index = 1, count do
		local entry_symbol<const> = generated_symbol('entry')
		runner_body[#runner_body + 1] = local_statement(
			entry_symbol,
			index_expression(symbol_entries, numeric_literal(index)),
			true
		)
		runner_body[#runner_body + 1] = call_statement(call_expression(
			member_expression(entry_symbol, 'active_play_transform'),
			{
				entry_symbol,
				symbol_owner,
				symbol_previous_time_ms,
				symbol_time_ms,
			}
		))
	end
	return syntax_factory.chunk(block({
		return_statement({
			function_expression({
				symbol_entries, symbol_owner, symbol_previous_time_ms, symbol_time_ms,
			}, block(runner_body)),
		}),
	}))
end

return sequence_evaluator_syntax
