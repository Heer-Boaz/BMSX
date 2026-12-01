local dense_set<const> = {}

function dense_set.new(): table effects(alloc)
	return {
		items = {},
		indices = {},
	}
end

function dense_set.add(set: table, value: value): () effects(alloc, callback, mmio, unsafe)
	local items<const> = set.items
	local index<const> = #items + 1
	items[index] = value
	set.indices[value] = index
end

function dense_set.remove(set: table, value: value): () effects(alloc, callback, mmio, unsafe)
	local items<const> = set.items
	local indices<const> = set.indices
	local index<const> = indices[value]
	local last_index<const> = #items
	if index < last_index then
		local moved<const> = items[last_index]
		items[index] = moved
		indices[moved] = index
	end
	items[last_index] = nil
	indices[value] = nil
end

return dense_set
