local timeline_apply<const> = {}
local emit<const> = lua_compiler.function_builder

local nested_shape<const> = {}
local leaf_shape<const> = {}
local close_shape<const> = {}
local complete_shape<const> = {}
local weak_values<const> = { __mode = 'v' }
local step_appliers_by_output<const> = {}
local step_writers_by_binding<const> = {}

local retain_frame_shape
retain_frame_shape = function(cache, frame)
	for key, value in pairs(frame) do
		local next_cache = cache[key]
		if next_cache == nil then
			next_cache = {}
			cache[key] = next_cache
		end
		cache = next_cache
		local shape = leaf_shape
		if type(value) == 'table' then
			shape = nested_shape
		end
		next_cache = cache[shape]
		if next_cache == nil then
			next_cache = {}
			cache[shape] = next_cache
		end
		cache = next_cache
		if shape == nested_shape then
			cache = retain_frame_shape(cache, value)
			next_cache = cache[close_shape]
			if next_cache == nil then
				next_cache = {}
				cache[close_shape] = next_cache
			end
			cache = next_cache
		end
	end
	return cache
end

local emit_frame
emit_frame = function(fn, node, path, paths)
	for key, value in pairs(node) do
		local depth<const> = #path + 1
		path[depth] = key
		if type(value) == 'table' then
			emit_frame(fn, value, path, paths)
		else
			local retained<const> = {}
			paths[#paths + 1] = { binding_index = 1, path = retained }
			emit.argument(fn, 1, 'output_receivers')
			emit.field(fn, #paths)
			emit.argument(fn, 2, path[1])
			retained[1] = path[1]
			for i = 2, depth do
				retained[i] = path[i]
				emit.field(fn, path[i])
			end
			emit.store(fn, key)
		end
		path[depth] = nil
	end
end

-- The places which the frames write follow those of the tracks.
function timeline_apply.compile_frames(frames, track_paths)
	local frame_appliers<const> = {}
	local output_paths<const> = table.copy(track_paths)
	local applier_by_frame<const> = {}
	local shape_cache<const> = {}
	for i = 1, #frames do
		local frame<const> = frames[i]
		local apply_frame = applier_by_frame[frame]
		if apply_frame == nil then
			local shape<const> = retain_frame_shape(shape_cache, frame)
			apply_frame = shape[complete_shape]
			if apply_frame == nil then
				local fn<const> = emit.new(2, '[timeline.apply.frame]')
				emit_frame(fn, frame, {}, output_paths)
				apply_frame = emit.finish(fn)
				shape[complete_shape] = apply_frame
			end
			applier_by_frame[frame] = apply_frame
		end
		frame_appliers[i] = apply_frame
	end
	return frame_appliers, output_paths
end

-- Step bindings are fixed by the compiled sequence program. Resolve that
-- binding once here instead of branching for every crossed key at runtime.
function timeline_apply.compile_step_apply(path, apply, binding_index, writer_index, output_index)
	if apply ~= nil then
		if binding_index == 1 then
			return function(entry, value, params, evaluation)
				apply(entry.primary_binding, value, params, evaluation)
			end
		end
		return function(entry, value, params, evaluation)
			apply(entry.bindings[binding_index], value, params, evaluation)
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
