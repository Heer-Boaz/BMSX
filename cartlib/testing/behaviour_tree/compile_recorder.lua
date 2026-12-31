local program<const> = require('cartlib/behaviour_tree/program')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')

local compile_recorder<const> = {}
compile_recorder.__index = compile_recorder

local placement_recorder<const> = {}
placement_recorder.__index = placement_recorder

local code_recorder<const> = {}
code_recorder.__index = code_recorder

local completion_recorder<const> = {}
completion_recorder.__index = completion_recorder

local binding_recorder<const> = {}
binding_recorder.__index = binding_recorder

-- The subjects own their observations. The recorder's indexes must not keep
-- an actor alive through a captured callback or a completed binding.
local weak_entries<const> = { __mode = 'kv' }
local program_capture<const> = {}
local bound_program<const> = {}

-- This is a compilation probe, not a source graph or a per-actor runtime
-- tracer. The compiler reports a node in each place where it hangs, and its
-- code once. `nodes` has a row for each compiled node, in the order in which
-- the compiler came to them; `occurrences` counts the nodes of the subtree in
-- all their places, the node itself included.
-- The temporary identity map is released with the compilation.
function placement_recorder:record(node, code)
	local capture<const> = self.capture
	local nodes<const>, parent<const> = capture.nodes, capture.parent
	if code == nil then
		local row<const> = #nodes.type + 1
		capture.rows[node] = row
		nodes.type[row] = node.type
		nodes.occurrences[row] = 1
		capture.parents[row] = parent
		capture.parent = row
	elseif parent ~= 0 then
		nodes.occurrences[parent] = nodes.occurrences[parent] + nodes.occurrences[capture.rows[node]]
	end
end

function code_recorder:record(node, code)
	local capture<const> = self.capture
	local nodes<const>, row<const> = capture.nodes, capture.rows[node]
	local parent<const> = capture.parents[row]
	nodes.slot_count[row] = code.layout.slot_count
	nodes.evaluate[row] = code.evaluate
	nodes.reset[row] = code.reset or false
	if parent ~= 0 then
		nodes.occurrences[parent] = nodes.occurrences[parent] + nodes.occurrences[row]
	end
	capture.parent = parent
end

function completion_recorder:record(compiled, layout)
	local nodes<const> = self.capture.nodes
	local record<const> = {
		nodes = nodes,
		node_count = nodes.occurrences[1],
		declaration_count = #nodes.type,
		slot_count = layout.slot_count,
		memory_slots = layout.memory_slots,
		service_count = #layout.service_offsets,
	}
	compiled[program_capture] = record
	self.owner.programs[compiled] = record
end

-- Associate the instance with the program it was constructed from.
function binding_recorder:record(component, compiled)
	component[bound_program] = compiled
	self.completed_bindings[component] = compiled
end

function compile_recorder.new()
	local completed_bindings<const> = setmetatable({}, weak_entries)
	local self<const> = setmetatable({
		programs = setmetatable({}, weak_entries),
		completed_bindings = completed_bindings,
	}, compile_recorder)
	blua32.trace_sink(program, 'bt.compile.begin', self)
	blua32.trace_sink(bt_component, 'bt.bind.complete', setmetatable({
		completed_bindings = completed_bindings,
	}, binding_recorder))
	return self
end

function compile_recorder:record(compilation)
	local capture<const> = {
		nodes = { type = {}, occurrences = {}, slot_count = {}, evaluate = {}, reset = {} },
		rows = {},
		parents = {},
		parent = 0,
	}
	blua32.trace_sink(compilation, 'bt.compile.node', setmetatable({ capture = capture }, placement_recorder))
	blua32.trace_sink(compilation, 'bt.compile.code', setmetatable({ capture = capture }, code_recorder))
	blua32.trace_sink(compilation, 'bt.compile.end', setmetatable({ capture = capture, owner = self }, completion_recorder))
end

function compile_recorder:dispose()
	blua32.trace_sink(program, 'bt.compile.begin', nil)
	blua32.trace_sink(bt_component, 'bt.bind.complete', nil)
end

return compile_recorder
