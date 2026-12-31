local blackboard_program<const> = require('cartlib/behaviour_tree/blackboard_program')
local decorator_program<const> = require('cartlib/behaviour_tree/decorator_program')
local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')
local selector_program<const> = require('cartlib/behaviour_tree/selector_program')
local service_program<const> = require('cartlib/behaviour_tree/service_program')
local task_program<const> = require('cartlib/behaviour_tree/task_program')
local timeline_task<const> = require('cartlib/behaviour_tree/timeline_task')
local wait_task<const> = require('cartlib/behaviour_tree/wait_task')

-- Each authored node is lowered once into an evaluator, however many places of the
-- tree it hangs in: what differs between those places is only where its slots are,
-- and that comes with the call (execution_layout.lua). Sequence and the selectors
-- retain only their active child; Simple Parallel selects its execution policy
-- before the frame path. The resulting evaluator allocates nothing and never
-- interprets authored nodes.
--
-- Every part is lowered to evaluate(target, execution, execution_state, base), a
-- reset with the same arguments if there is anything to break off, and the layout of
-- its slots.

local node_program<const> = {}
local result_waiting<const> = result.waiting
local result_running<const> = result.running
local result_success<const> = result.success
local result_failure<const> = result.failure
local compile_by_type<const> = {}

local return_success<const> = function()
	return result_success
end

local return_failure<const> = function()
	return result_failure
end

local compile_node<const> = function(node, compilation)
	local code_by_node<const> = compilation.code_by_node
	local code = code_by_node[node]
	blua32.trace(compilation, 'bt.compile.node', node, code)
	if code ~= nil then
		return code
	end
	local evaluate, reset, layout = compile_by_type[node.type](node, compilation)
	local services<const>, decorators<const> = node.services, node.decorators
	if services ~= nil then
		evaluate, reset, layout = service_program.compile(services, evaluate, reset, layout)
	end
	local branch
	if decorators ~= nil then
		evaluate, reset, layout, branch = decorator_program.compile(decorators, compilation, evaluate, reset, layout)
	end
	code = { evaluate = evaluate, reset = reset, layout = layout, branch = branch }
	code_by_node[node] = code
	blua32.trace(compilation, 'bt.compile.code', node, code)
	return code
end

local refuse_takeover<const> = function(branch)
	if branch ~= nil and branch.takes_over ~= nil then
		error('observer_aborts lower_priority and both need a selector with a fixed order as parent')
	end
end

local compile_child<const> = function(node, compilation)
	local code<const> = compile_node(node, compilation)
	refuse_takeover(code.branch)
	return code.evaluate, code.reset, code.layout
end

-- The first slot is for the child that is active, the children stand behind it.
local compile_children<const> = function(nodes, compilation, has_lower_priorities)
	local evaluators<const>, resetters<const>, offsets<const>, branches<const> = {}, {}, {}, {}
	local layout<const> = execution_layout.new(1)
	for index = 1, #nodes do
		local code<const> = compile_node(nodes[index], compilation)
		if not has_lower_priorities then
			refuse_takeover(code.branch)
		end
		evaluators[index] = code.evaluate
		resetters[index] = code.reset or false
		offsets[index] = execution_layout.enclose(layout, code.layout)
		branches[index] = code.branch or false
	end
	return { evaluators = evaluators, resetters = resetters, offsets = offsets, branches = branches, layout = layout }
end

compile_by_type.sequence = function(node, compilation)
	local child_count<const> = #node.children
	if child_count == 0 then
		return return_success, nil, execution_layout.stateless
	end
	if child_count == 1 then
		return compile_child(node.children[1], compilation)
	end
	local children<const> = compile_children(node.children, compilation)
	local evaluators<const>, resetters<const>, offsets<const> = children.evaluators, children.resetters, children.offsets
	return function(target, execution, execution_state, base)
		local child_index = execution_state[base] or 1
		while child_index <= child_count do
			local status<const> = evaluators[child_index](target, execution, execution_state, base + offsets[child_index])
			if status ~= result_success then
				execution_state[base] = status < result_success and child_index
				return status
			end
			child_index = child_index + 1
		end
		execution_state[base] = false
		return result_success
	end, function(target, execution, execution_state, base)
		local child_index<const> = execution_state[base]
		if child_index then
			execution_state[base] = false
			local reset_child<const> = resetters[child_index]
			if reset_child then
				reset_child(target, execution, execution_state, base + offsets[child_index])
			end
		end
	end, children.layout
end

compile_by_type.selector = function(node, compilation)
	local child_count<const> = #node.children
	if child_count == 0 then
		return return_failure, nil, execution_layout.stateless
	end
	if child_count == 1 then
		local code<const> = compile_node(node.children[1], compilation)
		return code.evaluate, code.reset, code.layout
	end
	return selector_program.compile_fixed(compile_children(node.children, compilation, true))
end

compile_by_type.random_selector = function(node, compilation)
	return selector_program.compile_random(compile_children(node.children, compilation))
end

local compile_choices<const> = function(choices, compilation)
	local nodes<const> = {}
	for index = 1, #choices do
		nodes[index] = choices[index].child
	end
	return compile_children(nodes, compilation)
end

compile_by_type.weighted_random_selector = function(node, compilation)
	return selector_program.compile_weighted_random(compile_choices(node.choices, compilation), node.choices)
end

compile_by_type.utility_selector = function(node, compilation)
	return selector_program.compile_utility(compile_choices(node.choices, compilation), node.choices, node.reconsider)
end

local compile_parallel_abort_background<const> = function(node, compilation)
	local layout<const> = execution_layout.new(0)
	local evaluate_main<const>, reset_main<const>, main_layout<const> = compile_child(node.main_task, compilation)
	local evaluate_background<const>, reset_background<const>, background_layout<const> =
		compile_child(node.background_tree, compilation)
	execution_layout.enclose(layout, main_layout)
	local background_offset<const> = execution_layout.enclose(layout, background_layout)
	local reset<const> = function(target, execution, execution_state, base)
		if reset_main ~= nil then
			reset_main(target, execution, execution_state, base)
		end
		if reset_background ~= nil then
			reset_background(target, execution, execution_state, base + background_offset)
		end
	end
	if not layout.is_event_driven then
		return function(target, execution, execution_state, base)
			local main_status<const> = evaluate_main(target, execution, execution_state, base)
			if main_status ~= result_running then
				reset(target, execution, execution_state, base)
				return main_status
			end
			local background_base<const> = base + background_offset
			local background_status<const> = evaluate_background(target, execution, execution_state, background_base)
			if background_status ~= result_running and reset_background ~= nil then
				reset_background(target, execution, execution_state, background_base)
			end
			return result_running
		end, reset, layout
	end
	return function(target, execution, execution_state, base)
		local main_status<const> = evaluate_main(target, execution, execution_state, base)
		if main_status >= result_success then
			reset(target, execution, execution_state, base)
			return main_status
		end
		local background_base<const> = base + background_offset
		local background_status<const> = evaluate_background(target, execution, execution_state, background_base)
		if background_status >= result_success then
			if reset_background ~= nil then
				reset_background(target, execution, execution_state, background_base)
			end
			return result_running
		end
		if main_status == result_running or background_status == result_running then
			return result_running
		end
		return result_waiting
	end, reset, layout
end

-- The status of the main Task is in the first slot.
local compile_parallel_wait_for_background<const> = function(node, compilation)
	-- An already-running main Task leaves an admitted background tree to finish
	-- regardless of its eventual result. A main Task that fails on its first
	-- search never admits the background; UE only forces that first background
	-- search for immediate success.
	local layout<const> = execution_layout.new(1)
	local evaluate_main<const>, reset_main<const>, main_layout<const> = compile_child(node.main_task, compilation)
	local evaluate_background<const>, reset_background<const>, background_layout<const> =
		compile_child(node.background_tree, compilation)
	execution_layout.enclose(layout, main_layout)
	local background_offset<const> = execution_layout.enclose(layout, background_layout)
	local reset<const> = function(target, execution, execution_state, base)
		execution_state[base] = false
		if reset_main ~= nil then
			reset_main(target, execution, execution_state, base + 1)
		end
		if reset_background ~= nil then
			reset_background(target, execution, execution_state, base + background_offset)
		end
	end
	if not layout.is_event_driven then
		return function(target, execution, execution_state, base)
			local previous_main_status<const> = execution_state[base]
			local main_status = previous_main_status
			if not main_status or main_status == result_running then
				main_status = evaluate_main(target, execution, execution_state, base + 1)
				if not previous_main_status and main_status == result_failure then
					reset(target, execution, execution_state, base)
					return result_failure
				end
				if main_status ~= previous_main_status then
					execution_state[base] = main_status
				end
			end
			local background_base<const> = base + background_offset
			local background_status<const> = evaluate_background(target, execution, execution_state, background_base)
			if background_status ~= result_running then
				if main_status >= result_success then
					reset(target, execution, execution_state, base)
					return main_status
				end
				if reset_background ~= nil then
					reset_background(target, execution, execution_state, background_base)
				end
			end
			return result_running
		end, reset, layout
	end
	return function(target, execution, execution_state, base)
		local previous_main_status<const> = execution_state[base]
		local main_status = previous_main_status
		if not main_status or main_status == result_running then
			main_status = evaluate_main(target, execution, execution_state, base + 1)
			if not previous_main_status and main_status == result_failure then
				reset(target, execution, execution_state, base)
				return result_failure
			end
			execution_state[base] = main_status < result_success and result_running or main_status
		end
		local background_base<const> = base + background_offset
		local background_status<const> = evaluate_background(target, execution, execution_state, background_base)
		if main_status >= result_success then
			if background_status >= result_success then
				reset(target, execution, execution_state, base)
				return main_status
			end
			return background_status
		end
		if background_status >= result_success then
			if reset_background ~= nil then
				reset_background(target, execution, execution_state, background_base)
			end
			return result_running
		end
		if main_status == result_running or background_status == result_running then
			return result_running
		end
		return result_waiting
	end, reset, layout
end

local compile_parallel_by_finish_mode<const> = {
	abort_background = compile_parallel_abort_background,
	wait_for_background = compile_parallel_wait_for_background,
}

-- UE Simple Parallel admits one main Task and one background subtree. The main
-- Task is evaluated first; a completed background subtree is restarted on the
-- following tree update while the main Task remains active. Finish mode is
-- resolved here so the 50 Hz evaluator contains neither a mode branch nor a
-- child loop/state array.
compile_by_type.simple_parallel = function(node, compilation)
	return compile_parallel_by_finish_mode[node.finish_mode](node, compilation)
end

compile_by_type.task = task_program.compile
compile_by_type.timeline = timeline_task.compile
compile_by_type.wait = wait_task.compile

compile_by_type.set_blackboard = blackboard_program.compile_set
compile_by_type.add_blackboard = blackboard_program.compile_add

node_program.compile = compile_child

return node_program
