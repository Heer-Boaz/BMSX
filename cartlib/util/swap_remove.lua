local swap_remove<const> = function(array: table, index: i32): () effects(alloc, callback, mmio, unsafe)
	local last_index<const> = #array
	array[index] = array[last_index]
	array[last_index] = nil
end

return swap_remove
