local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Task definitions are immutable shared node types. They own their lifecycle
-- callbacks and whether their implementation needs per-agent node memory; a
-- tree placement only selects the task and authors generic placement policy
-- such as its tick interval. Stateless ticking tasks remain a direct evaluator
-- call. Latent tasks retain one activity slot so branch abortion can distinguish
-- an executing task from an already completed task. An authored interval is
-- lowered into a dedicated countdown evaluator; skipped updates do not enter
-- the cart callback and do not allocate task memory. A ticking task without an
-- Execute callback begins its interval on admission and receives its first Tick
-- only when that interval expires.
--
-- Stateless callbacks receive (target, execution). A task with node_memory
-- receives (target, node_memory, execution).
--
-- The first slot of a task with an activity tells whether it is active, and its
-- node memory comes next. The updates until its next tick are in the last one.

local task_program<const> = {}
local result_running<const> = result.running
local result_success<const> = result.success
local stateless<const> = execution_layout.stateless

local compile_reset<const> = function(abort, uses_node_memory)
	if abort == nil then
		return function(_target, _execution, execution_state, base)
			execution_state[base] = false
		end
	end
	if uses_node_memory then
		return function(target, execution, execution_state, base)
			if execution_state[base] then
				execution_state[base] = false
				abort(target, execution_state[base + 1], execution)
			end
		end
	end
	return function(target, execution, execution_state, base)
		if execution_state[base] then
			execution_state[base] = false
			abort(target, execution)
		end
	end
end

local compile_ticking_task<const> = function(tick, abort, uses_node_memory)
	if abort == nil then
		if not uses_node_memory then
			return tick, nil, stateless
		end
		return function(target, execution, execution_state, base)
			return tick(target, execution_state[base], execution)
		end, nil, execution_layout.new(1, 0)
	end
	if uses_node_memory then
		return function(target, execution, execution_state, base)
			local status<const> = tick(target, execution_state[base + 1], execution)
			execution_state[base] = status < result_success
			return status
		end, compile_reset(abort, true), execution_layout.new(2, 1)
	end
	return function(target, execution, execution_state, base)
		local status<const> = tick(target, execution)
		execution_state[base] = status < result_success
		return status
	end, compile_reset(abort), execution_layout.new(1)
end

local compile_interval_task<const> = function(execute, tick, abort, uses_node_memory, interval_ticks)
	if uses_node_memory then
		return function(target, execution, execution_state, base)
			local status
			if execution_state[base] then
				local remaining<const> = execution_state[base + 2] - 1
				if remaining > 0 then
					execution_state[base + 2] = remaining
					return result_running
				end
				execution_state[base + 2] = interval_ticks
				status = tick(target, execution_state[base + 1], execution)
			else
				if execute == nil then
					status = result_running
				else
					status = execute(target, execution_state[base + 1], execution)
				end
				execution_state[base + 2] = interval_ticks
			end
			execution_state[base] = status < result_success
			return status
		end, compile_reset(abort, true), execution_layout.new(3, 1)
	end
	return function(target, execution, execution_state, base)
		local status
		if execution_state[base] then
			local remaining<const> = execution_state[base + 1] - 1
			if remaining > 0 then
				execution_state[base + 1] = remaining
				return result_running
			end
			execution_state[base + 1] = interval_ticks
			status = tick(target, execution)
		else
			if execute == nil then
				status = result_running
			else
				status = execute(target, execution)
			end
			execution_state[base + 1] = interval_ticks
		end
		execution_state[base] = status < result_success
		return status
	end, compile_reset(abort), execution_layout.new(2)
end

local compile_latent_task<const> = function(execute, tick, abort, uses_node_memory)
	if uses_node_memory then
		return function(target, execution, execution_state, base)
			local memory<const> = execution_state[base + 1]
			local status
			if execution_state[base] then
				status = tick(target, memory, execution)
			else
				status = execute(target, memory, execution)
			end
			execution_state[base] = status < result_success
			return status
		end, compile_reset(abort, true), execution_layout.new(2, 1)
	end
	return function(target, execution, execution_state, base)
		local status
		if execution_state[base] then
			status = tick(target, execution)
		else
			status = execute(target, execution)
		end
		execution_state[base] = status < result_success
		return status
	end, compile_reset(abort), execution_layout.new(1)
end

function task_program.compile(node)
	local task<const> = node.task
	local tick<const> = task.tick
	if tick == nil then
		return task.execute, nil, stateless
	end
	local execute<const> = task.execute
	local interval_ticks<const> = node.interval_ticks
	if interval_ticks ~= nil then
		return compile_interval_task(execute, tick, task.abort, task.node_memory, interval_ticks)
	end
	if execute == nil then
		return compile_ticking_task(tick, task.abort, task.node_memory)
	end
	return compile_latent_task(execute, tick, task.abort, task.node_memory)
end

return task_program
