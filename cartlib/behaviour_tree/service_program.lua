local execution_layout<const> = require('cartlib/behaviour_tree/execution_layout')
local result<const> = require('cartlib/behaviour_tree/result')

-- Service definitions are immutable shared auxiliary node types. They own
-- lifecycle callbacks and their node-memory requirement; a tree placement
-- selects the Service and authors its scheduling policy. The execution
-- component owns activity, integer cadence accumulators, optional per-agent
-- node memory and a preallocated dense lane of active Services. That lane
-- is advanced before Blackboard execution requests and the tree evaluator. A
-- branch transition changes the retained lane; recursive subtree traversal is
-- not used as a Service scheduler.
--
-- An authored interval carries a period and the amount of timebase units
-- advanced by one behaviour-tree tick. Admission retains both integers; the
-- runtime uses a remainder accumulator to preserve non-integral tick periods
-- without floating-point scheduler state or drift.
-- Activation initializes that accumulator; only tick_on_search_start invokes
-- the callback during the admitting search.
-- Stateless callbacks receive (target, execution, elapsed_ticks); callbacks on
-- a Service with node_memory receive
-- (target, node_memory, execution, elapsed_ticks).

local service_program<const> = {}
local result_success<const> = result.success

local remove_active_service<const> = function(execution, base)
	local active_services<const>, active_service_count<const> = execution._active_services, execution._active_service_count
	local position = 1
	while active_services[position] ~= base do
		position = position + 1
	end
	for index = position, active_service_count - 1 do
		active_services[index] = active_services[index + 1]
	end
	active_services[active_service_count] = false
	execution._active_service_count = active_service_count - 1
end

-- A ticking Service has its phase and the updates since its last tick in its first two slots. Its node
-- memory comes behind them.
local compile_service<const> = function(definition)
	local service<const> = definition.service
	local on_search_start<const> = service.on_search_start
	local on_become_relevant<const> = service.on_become_relevant
	local on_tick<const> = service.on_tick
	local on_cease_relevant<const> = service.on_cease_relevant
	local tick_on_search_start<const> = definition.tick_on_search_start
	local restart_timer_on_each_activation<const> = definition.restart_timer_on_each_activation
	local uses_node_memory<const> = service.node_memory
	local memory_offset<const> = on_tick ~= nil and 2 or 0
	local layout<const> = uses_node_memory and execution_layout.new(memory_offset + 1, memory_offset)
		or execution_layout.new(memory_offset)
	local tick
	if on_tick ~= nil then
		local interval<const> = definition.interval
		local period_units<const> = interval.period_units
		local units_per_tick<const> = interval.units_per_tick
		tick = function(target, execution, execution_state, base)
			local phase<const> = execution_state[base] + units_per_tick
			local elapsed<const> = execution_state[base + 1] + 1
			if phase < period_units then
				execution_state[base] = phase
				execution_state[base + 1] = elapsed
				return
			end
			execution_state[base] = phase - period_units
			execution_state[base + 1] = 0
			if uses_node_memory then
				on_tick(target, execution_state[base + memory_offset], execution, elapsed)
			else
				on_tick(target, execution, elapsed)
			end
		end
		layout.service_offsets[1], layout.service_ticks[1] = 0, tick
	end
	local start<const> = function(target, execution, execution_state, base)
		if on_tick ~= nil then
			if restart_timer_on_each_activation or not execution_state[base] then
				execution_state[base] = 0
				execution_state[base + 1] = 0
			end
		end
		if on_search_start ~= nil then
			if uses_node_memory then
				on_search_start(target, execution_state[base + memory_offset], execution)
			else
				on_search_start(target, execution)
			end
		end
		if tick_on_search_start then
			if uses_node_memory then
				on_tick(target, execution_state[base + memory_offset], execution, 0)
			else
				on_tick(target, execution, 0)
			end
			execution_state[base] = 0
			execution_state[base + 1] = 0
		end
		if on_become_relevant ~= nil then
			if uses_node_memory then
				on_become_relevant(target, execution_state[base + memory_offset], execution)
			else
				on_become_relevant(target, execution)
			end
		end
		if tick ~= nil then
			local active_service_count<const> = execution._active_service_count + 1
			execution._active_service_count = active_service_count
			execution._active_services[active_service_count] = base
		end
	end
	if tick == nil and on_cease_relevant == nil then
		return start, nil, layout
	end
	return start, function(target, execution, execution_state, base)
		if tick ~= nil then
			remove_active_service(execution, base)
		end
		if on_cease_relevant ~= nil then
			if uses_node_memory then
				on_cease_relevant(target, execution_state[base + memory_offset], execution)
			else
				on_cease_relevant(target, execution)
			end
		end
	end, layout
end

-- The Services of one node, as if they were one.
local compile_services<const> = function(definitions)
	local service_count<const> = #definitions
	if service_count == 1 then
		return compile_service(definitions[1])
	end
	local starts<const>, stops<const>, offsets<const> = {}, {}, {}
	local layout<const> = execution_layout.new(0)
	for index = 1, service_count do
		local start<const>, stop<const>, service_layout<const> = compile_service(definitions[index])
		starts[index] = start
		stops[index] = stop or false
		offsets[index] = execution_layout.enclose(layout, service_layout)
	end
	return function(target, execution, execution_state, base)
		for index = 1, service_count do
			starts[index](target, execution, execution_state, base + offsets[index])
		end
	end, function(target, execution, execution_state, base)
		for index = 1, service_count do
			local stop<const> = stops[index]
			if stop then
				stop(target, execution, execution_state, base + offsets[index])
			end
		end
	end, layout
end

-- Whether the Services are active is in the first slot. Then they come, and what they belong to behind them.
function service_program.compile(definitions, evaluate, reset_child, child_layout)
	local layout<const> = execution_layout.new(1)
	local start_services<const>, stop_services<const>, services_layout<const> = compile_services(definitions)
	execution_layout.enclose(layout, services_layout)
	local child_offset<const> = execution_layout.enclose(layout, child_layout)
	local reset<const> = function(target, execution, execution_state, base)
		if execution_state[base] then
			execution_state[base] = false
			if stop_services ~= nil then
				stop_services(target, execution, execution_state, base + 1)
			end
		end
		if reset_child ~= nil then
			reset_child(target, execution, execution_state, base + child_offset)
		end
	end
	return function(target, execution, execution_state, base)
		if not execution_state[base] then
			execution_state[base] = true
			start_services(target, execution, execution_state, base + 1)
		end
		local status<const> = evaluate(target, execution, execution_state, base + child_offset)
		if status >= result_success then
			reset(target, execution, execution_state, base)
		end
		return status
	end, reset, layout
end

-- The callbacks that tick the Services of a tree, or nil if there are none. An active Service is known by
-- its base only, and this tells what to call for it.
function service_program.compile_ticks(layout)
	local offsets<const>, ticks<const> = layout.service_offsets, layout.service_ticks
	if #offsets == 0 then
		return nil
	end
	local tick_by_base<const> = {}
	for index = 1, #offsets do
		tick_by_base[execution_layout.root_base + offsets[index]] = ticks[index]
	end
	return function(target, execution, execution_state)
		local active_services<const> = execution._active_services
		for index = 1, execution._active_service_count do
			local base<const> = active_services[index]
			tick_by_base[base](target, execution, execution_state, base)
		end
	end
end

return service_program
