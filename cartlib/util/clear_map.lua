local clear_map<const> = function(map: table): () effects(alloc, callback, mmio, unsafe)
	for key in next, map do
		map[key] = nil
	end
end

return clear_map
