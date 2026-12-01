module<const, unsafe>

local isa<const> = require('bmsx/blua32')
local capacity<const> = 0x80000
local page_shift<const> = 10
local page_bytes<const> = 1 << page_shift
local size_mask<const> = 0x7fffffff

struct runtime_code_block
	size_flags: u32
	function_count: u32
	metadata_offset: u32
	metadata_bytes: u32
end

bss runtime_code_base: addr
-- Each page names the allocator block containing its first byte, in
-- function-alignment units from the arena start. A split or coalesce
-- updates just the page boundaries whose owner changes.
bss runtime_code_pages: u16[capacity >> page_shift]

local index_extent<const> = function(first, last, owner)
	local start<const> = *runtime_code_base
	local pages<const>: *u16 = runtime_code_pages
	local unit<const> = blua32.isub(owner, start) // isa.function_alignment
	for p = (blua32.isub(first, start) + page_bytes - 1) >> page_shift, (blua32.isub(last, start) - 1) >> page_shift do
		pages[p] = unit
	end
end

-- The issuing instruction, not the continuation, belongs to the block.
-- Function records within one load() allocation are in increasing code order.
local function_at<const> = function(pc)
	local start<const> = *runtime_code_base
	local pages<const>: *u16 = runtime_code_pages
	local address = start + pages[(blua32.isub(pc, start) - isa.instruction_bytes) >> page_shift] * isa.function_alignment
	local block: *runtime_code_block = address
	local next = address + (block.size_flags & size_mask)
	while blua32.word_lt(next, pc) do
		address = next
		block = address
		next = address + (block.size_flags & size_mask)
	end
	local functions<const>: *u32 = address + sizeof(runtime_code_block)
	local stride<const> = isa.function_record_size // sizeof(u32)
	local first, last = 0, block.function_count
	while blua32.word_lt(first, last) do
		local mid<const> = (first + last) >> 1
		if blua32.word_lt(functions[mid * stride + isa.function_code_address_word_index], pc) then first = mid + 1 else last = mid end
	end
	return &functions[(first - 1) * stride]
end

-- The page index narrows the search to allocator blocks intersecting one page.
-- Admission accepts metadata only within a live block's immutable metadata
-- extent; code bytes and free blocks cannot impersonate descriptors.
local contains_metadata<const> = function(pointer: addr, bytes: u32): bool effects(read_heap, trap, unsafe)
	local start<const>: addr = *runtime_code_base
	local relative<const>: u32 = u32.bits(word(pointer)) - u32.bits(word(start))
	if start == addr(0) or relative >= u32(capacity) or bytes > u32(capacity) - relative then return false end
	local pages<const>: *u16 = runtime_code_pages
	local first<const>: u32 = pages[relative >> page_shift] * u32(isa.function_alignment)
	if first > relative then return false end
	local offset: u32 = first
	while offset <= relative do
		local block<const>: *runtime_code_block = start + i32(offset)
		local size<const>: u32 = block.size_flags & u32(size_mask)
		if size < 16 or size > u32(capacity) - offset then return false end
		if relative - offset < size then
			if (block.size_flags & u32(0x80000000)) == 0 or block.function_count > (size - 16) // 48 then return false end
			local metadata<const>: u32 = block.metadata_offset
			local count<const>: u32 = block.metadata_bytes
			if metadata < 16 + block.function_count * 48 or metadata > size or count > size - metadata then return false end
			local at<const>: u32 = relative - offset
			return at >= metadata and at - metadata <= count and bytes <= count - (at - metadata)
		end
		offset = offset + size
	end
	return false
end

return { base = runtime_code_base, capacity = capacity, size_mask = size_mask, index_extent = index_extent, function_at = function_at, contains_metadata = contains_metadata }
