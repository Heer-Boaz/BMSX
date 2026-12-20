-- spec/blua32/diagnostics. Both the position and the inline stack cursor
-- live in registers; an interrupt can resolve another PC independently.
local lines<const> = {}

local unsigned<const> = function(address)
	local cursor: *u8 = address
	local value = *cursor
	cursor = cursor + 1
	if value >= 128 then
		value = value & 127
		local shift = 7
		repeat
			local digit<const> = *cursor
			cursor = cursor + 1
			value = value | ((digit & 127) << shift)
			shift = shift + 7
		until digit < 128
	end
	return value, cursor
end

local signed<const> = function(address)
	local value<const>, cursor<const> = unsigned(address)
	return (value >> 1) ~ -(value & 1), cursor
end

function lines.lookup(domain, pc)
	local base = 0x10000000
	local limit = 0x30000000
	if domain == 0xffffffff then
		base = 0
		limit = 0x01000000
	end
	if pc < base or pc >= limit then return nil, 0, 0, 0, 0, 0 end
	local header<const>: *word = base
	local offset<const> = header[13]
	if offset == 0 then return nil, 0, 0, 0, 0, 0 end
	local address<const> = base + offset
	local directory<const>: *word = address
	local blocks<const>: *word = address + 8
	local last = directory[0]
	if pc >= blocks[last * 2] then return nil, 0, 0, 0, 0, 0 end
	local first = 0
	while first < last do
		local middle<const> = (first + last) >> 1
		if blocks[middle * 2] <= pc then
			first = middle + 1
		else
			last = middle
		end
	end
	if first == 0 then return nil, 0, 0, 0, 0, 0 end
	local block<const> = (first - 1) * 2
	local current = blocks[block] - 4
	local start<const>: *u8 = address + blocks[block + 1]
	local cursor: *u8 = start + start[0] + (start[1] << 8)
	local file, line, column, chain = 0, 0, 0, 0
	local gap = false
	while current < pc do
		local tag<const> = *cursor
		cursor = cursor + 1
		if tag < 128 then
			current = current + ((tag & 3) + 1) * 4
			if current > pc then break end
			column = column + (tag >> 2) - 16
			gap = false
		else
			if tag == 255 then break end
			local skip = (tag >> 4) & 7
			local delta
			if skip == 7 then
				delta, cursor = unsigned(cursor)
				skip = skip + delta
			end
			current = current + (skip + 1) * 4
			if current > pc then break end
			if (tag & 4) ~= 0 then chain, cursor = unsigned(cursor) end
			if (tag & 2) ~= 0 then
				delta, cursor = signed(cursor)
				file = file + delta
			end
			if (tag & 1) ~= 0 then
				delta, cursor = signed(cursor)
				line = line + delta
			end
			gap = (tag & 8) ~= 0
			if not gap then
				delta, cursor = signed(cursor)
				column = column + delta
			end
		end
	end
	if gap then file = -1 end
	if chain == 0 then return address, file, line, column, 0, 0 end
	local node<const> = start + chain
	return address, file, line, column, node, (unsigned(node))
end

function lines.position(address, file, line, column, chain, depth, inner)
	if address == nil then return nil end
	if depth < inner then
		while true do
			local _<const>, cursor<const> = unsigned(chain)
			local distance<const>, site = unsigned(cursor)
			inner = inner - 1
			if inner == depth then
				file, site = unsigned(site)
				line, site = unsigned(site)
				column = unsigned(site)
				break
			end
			chain = chain - distance
		end
	end
	if file == -1 then return nil end
	local directory<const>: *word = address
	local files<const>: *word = address + directory[1]
	return address + files[file * 2], files[file * 2 + 1], line, column
end

function lines.find(domain, pc)
	local address<const>, file<const>, line<const>, column<const>, chain<const>, inner<const> = lines.lookup(domain, pc)
	return lines.position(address, file, line, column, chain, inner, inner)
end

return lines
