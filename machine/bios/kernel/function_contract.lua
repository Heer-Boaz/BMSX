module<const, unsafe>

local metadata<const> = require('kernel/metadata_address')
local _format<const> = require('kernel/managed_record_layout')

-- One temporary array is both the insertion-order worklist and the visited
-- pair tree. Entries are inline payloads, not separately allocated nodes.
-- Red-black insertion bounds lookup depth independently of address/hash order.
struct signature_pair_node
	actual: addr
	expected: addr
	left: i32
	right: i32
	parent: i32
	red: bool
end

-- -1 is a mismatch, 0 finishes without workspace, 1 needs nested Fn checks.
local shallow<const> = function(actual: addr, expected: addr, exact_effects: bool): i32 effects(read_heap, trap, unsafe)
	if actual == expected then return 0 end
	local a<const>: *managed_signature_descriptor = actual
	local e<const>: *managed_signature_descriptor = expected
	if a.parameter_count ~= e.parameter_count or a.result_count ~= e.result_count or a.flags ~= e.flags then return -1 end
	if exact_effects then
		if a.effects ~= e.effects then return -1 end
	elseif (a.effects & ~e.effects) ~= 0 then return -1 end
	local nested = 0
	for tuple = 0, 1 do
		local count: u32 = a.parameter_count
		local left: *managed_type_reference = metadata.bind(actual, a.parameters)
		local right: *managed_type_reference = metadata.bind(expected, e.parameters)
		if tuple ~= 0 then
			count = a.result_count
			left = metadata.bind(actual, a.results)
			right = metadata.bind(expected, e.results)
		end
		for index = 0, i32(count) - 1 do
			if left[index].kind ~= right[index].kind then return -1 end
			local l<const>: addr = metadata.bind(actual, left[index].detail)
			local r<const>: addr = metadata.bind(expected, right[index].detail)
			if l ~= r then
				if (left[index].kind & u32(0x7fffffff)) ~= 10 then return -1 end
				nested = 1
			end
		end
	end
	return nested
end

local rotate_left<const> = function(queue: buffer<signature_pair_node>, root: i32, x: i32): i32 effects(write_heap, trap)
	local y<const>: i32 = queue.data[x].right
	local beta<const>: i32 = queue.data[y].left
	queue.data[x].right = beta
	if beta >= 0 then queue.data[beta].parent = x end
	local parent<const>: i32 = queue.data[x].parent
	queue.data[y].parent = parent
	if parent < 0 then root = y
	elseif x == queue.data[parent].left then queue.data[parent].left = y
	else queue.data[parent].right = y end
	queue.data[y].left = x
	queue.data[x].parent = y
	return root
end

local rotate_right<const> = function(queue: buffer<signature_pair_node>, root: i32, x: i32): i32 effects(write_heap, trap)
	local y<const>: i32 = queue.data[x].left
	local beta<const>: i32 = queue.data[y].right
	queue.data[x].left = beta
	if beta >= 0 then queue.data[beta].parent = x end
	local parent<const>: i32 = queue.data[x].parent
	queue.data[y].parent = parent
	if parent < 0 then root = y
	elseif x == queue.data[parent].right then queue.data[parent].right = y
	else queue.data[parent].left = y end
	queue.data[y].right = x
	queue.data[x].parent = y
	return root
end

local enqueue<const> = function(queue: buffer<signature_pair_node>, root: i32, count: i32, actual: addr, expected: addr): (i32, i32) effects(alloc, unsafe)
	if actual == expected then return root, count end
	local parent = -1
	local cursor = root
	local left = false
	local actual_word<const>: u32 = u32.bits(word(actual))
	local expected_word<const>: u32 = u32.bits(word(expected))
	while cursor >= 0 do
		local a<const>: addr = queue.data[cursor].actual
		local e<const>: addr = queue.data[cursor].expected
		if a == actual and e == expected then return root, count end
		parent = cursor
		left = actual_word < u32.bits(word(a)) or (a == actual and expected_word < u32.bits(word(e)))
		if left then cursor = queue.data[cursor].left else cursor = queue.data[cursor].right end
	end
	if count == #queue.data then
		buffer.resize(queue, u32(count) * 2, signature_pair_node{
			actual = addr(0), expected = addr(0), left = -1, right = -1, parent = -1, red = false,
		})
	end
	queue.data[count].actual = actual
	queue.data[count].expected = expected
	queue.data[count].left = -1
	queue.data[count].right = -1
	queue.data[count].parent = parent
	queue.data[count].red = true
	if parent < 0 then root = count
	elseif left then queue.data[parent].left = count
	else queue.data[parent].right = count end
	local node = count
	while node ~= root do
		parent = queue.data[node].parent
		if not queue.data[parent].red then break end
		local grand<const>: i32 = queue.data[parent].parent
		if parent == queue.data[grand].left then
			local uncle<const>: i32 = queue.data[grand].right
			if uncle >= 0 and queue.data[uncle].red then
				queue.data[parent].red = false
				queue.data[uncle].red = false
				queue.data[grand].red = true
				node = grand
			else
				if node == queue.data[parent].right then
					node = parent
					root = rotate_left(queue, root, node)
					parent = queue.data[node].parent
				end
				queue.data[parent].red = false
				local pivot<const>: i32 = queue.data[parent].parent
				queue.data[pivot].red = true
				root = rotate_right(queue, root, pivot)
			end
		else
			local uncle<const>: i32 = queue.data[grand].left
			if uncle >= 0 and queue.data[uncle].red then
				queue.data[parent].red = false
				queue.data[uncle].red = false
				queue.data[grand].red = true
				node = grand
			else
				if node == queue.data[parent].left then
					node = parent
					root = rotate_right(queue, root, node)
					parent = queue.data[node].parent
				end
				queue.data[parent].red = false
				local pivot<const>: i32 = queue.data[parent].parent
				queue.data[pivot].red = true
				root = rotate_left(queue, root, pivot)
			end
		end
	end
	queue.data[root].red = false
	return root, count + 1
end

local children<const> = function(queue: buffer<signature_pair_node>, root: i32, count: i32, actual: addr, expected: addr): (i32, i32) effects(alloc, unsafe)
	local a<const>: *managed_signature_descriptor = actual
	local e<const>: *managed_signature_descriptor = expected
	for tuple = 0, 1 do
		local length: u32 = a.parameter_count
		local left: *managed_type_reference = metadata.bind(actual, a.parameters)
		local right: *managed_type_reference = metadata.bind(expected, e.parameters)
		if tuple ~= 0 then
			length = a.result_count
			left = metadata.bind(actual, a.results)
			right = metadata.bind(expected, e.results)
		end
		for index = 0, i32(length) - 1 do
			if (left[index].kind & u32(0x7fffffff)) == 10 then
				root, count = enqueue(queue, root, count,
					metadata.bind(actual, left[index].detail), metadata.bind(expected, right[index].detail))
			end
		end
	end
	return root, count
end

-- Both operands' owning callables stay rooted by the generated callsite across
-- these ordinary allocations. The workspace contains non-GC metadata addresses;
-- its buffer/array lifetime ends with this check. No permanent registry exists.
local accepts<const> = function(actual: addr, expected: addr): i32 effects(alloc, unsafe)
	local initial<const>: i32 = shallow(actual, expected, false)
	if initial < 0 then return 0 end
	if initial == 0 then return 1 end
	local queue<const>: buffer<signature_pair_node> = buffer<signature_pair_node>(4, signature_pair_node{
		actual = addr(0), expected = addr(0), left = -1, right = -1, parent = -1, red = false,
	})
	local root, count = children(queue, -1, 0, actual, expected)
	local cursor = 0
	while cursor < count do
		local a<const>: addr = queue.data[cursor].actual
		local e<const>: addr = queue.data[cursor].expected
		local state<const>: i32 = shallow(a, e, true)
		if state < 0 then return 0 end
		if state ~= 0 then root, count = children(queue, root, count, a, e) end
		cursor = cursor + 1
	end
	return 1
end

return { accepts = accepts }
