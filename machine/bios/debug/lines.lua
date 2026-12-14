-- spec/blua32/diagnostics: the sorted range table ends at the file table.
local lines<const> = {}

function lines.lookup(domain, pc)
	local base = 0x10000000
	local limit = 0x30000000
	if domain == 0xffffffff then
		base = 0
		limit = 0x01000000
	end
	if pc < base or pc >= limit then return nil, nil, 0 end
	local header<const>: *word = base
	local offset<const> = header[13]
	if offset == 0 then return nil, nil, 0 end
	local address<const> = base + offset
	local directory<const>: *word = address
	local last = directory[0]
	local ranges<const>: *word = address + directory[1] - last * 16
	local first = 0
	while first < last do
		local middle<const> = (first + last) >> 1
		if ranges[middle * 4] <= pc then
			first = middle + 1
		else
			last = middle
		end
	end
	if first == 0 then return nil, nil, 0 end
	local record<const> = ranges + (first - 1) * 16
	local chain_offset<const> = ranges[first * 4 - 1]
	if chain_offset == 0 then return address, record, 0 end
	local chain<const>: *word = address + chain_offset
	return address, record, chain[0]
end

function lines.position(address, record, depth, inner)
	if address == nil then return nil end
	local directory<const>: *word = address
	local range<const>: *word = record
	local line_file = range[1]
	local column = range[2]
	if depth < inner then
		local calls<const>: *word = address + range[3]
		line_file = calls[1 + depth * 2]
		column = calls[2 + depth * 2]
	end
	if line_file == 0xffffffff then return nil end
	local files<const>: *word = address + directory[1]
	local file<const> = (line_file & 0xffff) * 2
	return address + files[file], files[file + 1], line_file >> 16, column
end

function lines.find(domain, pc)
	local address<const>, record<const>, inner<const> = lines.lookup(domain, pc)
	return lines.position(address, record, inner, inner)
end

return lines
