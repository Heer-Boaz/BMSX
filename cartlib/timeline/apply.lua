local timeline_apply<const> = {}
local emit<const> = lua_compiler.function_builder

local weak_values<const> = { __mode = 'v' }
local step_appliers_by_output<const> = {}
local step_writers_by_binding<const> = {}

-- Step bindings are fixed by the compiled sequence program. Resolve that
-- binding once here instead of branching for every crossed key at runtime.
function timeline_apply.compile_step_apply(path, apply, binding_index, writer_index, output_index)
	if apply ~= nil then
		if binding_index == 1 then
			return function(entry, value)
				apply(entry.primary_binding, value, entry.params, entry)
			end
		end
		return function(entry, value)
			apply(entry.bindings[binding_index], value, entry.params, entry)
		end
	end

	if writer_index ~= nil then
		local writers = step_writers_by_binding[binding_index]
		if writers == nil then
			writers = setmetatable({}, weak_values)
			step_writers_by_binding[binding_index] = writers
		end
		local writer<const> = writers[writer_index]
		if writer ~= nil then
			return writer
		end
		local fn<const> = emit.new(2, '[timeline.apply.step]')
		emit.argument(fn, 1, 'channel_writers')
		emit.field(fn, writer_index)
		if binding_index == 1 then
			emit.argument(fn, 1, 'primary_binding')
		else
			emit.argument(fn, 1, 'bindings')
			emit.field(fn, binding_index)
		end
		emit.argument(fn, 2)
		emit.call(fn, 2, 0)
		local compiled<const> = emit.finish(fn)
		writers[writer_index] = compiled
		return compiled
	end

	local leaf<const> = path[#path]
	local appliers = step_appliers_by_output[output_index]
	if appliers == nil then
		appliers = setmetatable({}, weak_values)
		step_appliers_by_output[output_index] = appliers
	end
	local applier<const> = appliers[leaf]
	if applier ~= nil then
		return applier
	end
	local fn<const> = emit.new(2, '[timeline.apply.step]')
	emit.argument(fn, 1, 'output_receivers')
	emit.field(fn, output_index)
	emit.argument(fn, 2)
	emit.store(fn, leaf)
	local compiled<const> = emit.finish(fn)
	appliers[leaf] = compiled
	return compiled
end

return timeline_apply
