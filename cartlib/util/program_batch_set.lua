local dense_set<const> = require('cartlib/util/dense_set')

local program_batch_set<const> = {}

-- Keep the dense lane's existing order. Sparse run boundaries belong to the
-- structural owner, so updates neither regroup instances nor allocate. A swap
-- removal changes only the run containing the replacement and the final run.
function program_batch_set.new(program_key)
	local set<const> = dense_set.new()
	set.program_key = program_key
	set.program_ends = {}
	set.programs = {}
	set.previous = {}
	set.last_first = 0
	return set
end

function program_batch_set.add(set, value)
	local index<const> = #set.items + 1
	local program<const> = set.program_key(value)
	local first<const> = set.last_first
	dense_set.add(set, value)
	if first ~= 0 and set.programs[first] == program then
		set.program_ends[first] = index
	else
		set.program_ends[index] = index
		set.programs[index] = program
		set.previous[index] = first
		set.last_first = index
	end
end

local replace_program<const> = function(set, index, program)
	local ends<const>, programs<const>, previous<const> = set.program_ends, set.programs, set.previous
	local first = index
	while ends[first] == nil do first = first - 1 end
	local last<const> = ends[first]
	local old_program<const> = programs[first]
	local prior = previous[first]
	if first < index then
		ends[first] = index - 1
		prior = first
	end
	if index < last then
		ends[index + 1] = last
		programs[index + 1] = old_program
		previous[index + 1] = index
		if last < #set.items then
			previous[last + 1] = index + 1
		else
			set.last_first = index + 1
		end
	end
	ends[index] = index
	programs[index] = program
	previous[index] = prior
	first = index
	if prior ~= 0 and programs[prior] == program then
		ends[prior] = index
		ends[index], programs[index], previous[index] = nil, nil, nil
		first = prior
	end
	local next_first<const> = ends[first] + 1
	if next_first <= #set.items and programs[next_first] == program then
		ends[first] = ends[next_first]
		ends[next_first], programs[next_first], previous[next_first] = nil, nil, nil
	end
	local successor<const> = ends[first] + 1
	if successor <= #set.items then
		previous[successor] = first
	else
		set.last_first = first
	end
end

function program_batch_set.remove(set, value)
	local index<const> = set.indices[value]
	local last_index<const> = #set.items
	local moved<const> = set.items[last_index]
	local tail<const> = set.last_first
	if tail == last_index then
		set.last_first = set.previous[tail]
		set.program_ends[tail], set.programs[tail], set.previous[tail] = nil, nil, nil
	else
		set.program_ends[tail] = last_index - 1
	end
	dense_set.remove(set, value)
	if index < last_index then
		local key<const> = set.program_key
		local program<const> = key(moved)
		if key(value) ~= program then
			replace_program(set, index, program)
		end
	end
end

return program_batch_set
