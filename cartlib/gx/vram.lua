local gx_display<const> = require('cartlib/gx/display')
local system_vram_region<const> = require('gpu/system_vram_region')

local vram<const> = {}

local vram_width<const> = 1024
local vram_height<const> = 1024

local allocations<const> = {}
local allocation_count

local align_at_or_after<const> = function(value, alignment)
	return value + (-value % alignment)
end

local blocker_at<const> = function(x, y, width, height, replaced)
	local right<const>, bottom<const> = x + width, y + height
	for i = 1, allocation_count do
		local slot<const> = allocations[i]
		if slot ~= replaced and slot.y < bottom and y < slot.y + slot.height
			and slot.x < right and x < slot.x + slot.width then
			return slot
		end
	end
end

-- One bit for each aligned 256x256 indexed-8 page (128 words by
-- 256 rows). Partial textures and palette strips can share a page.
local page_mask<const> = function(x, y, width, height)
	local first<const> = x >> 7
	local last<const> = (x + width - 1) >> 7
	local columns<const> = ((2 << (last - first)) - 1) << first
	local mask = 0
	for row = y >> 8, (y + height - 1) >> 8 do
		mask = mask | (columns << (row << 3))
	end
	return mask
end

-- Prefer the fewest newly occupied pages, then the lowest (y,x).
-- A blocker excludes all origins up to its right edge. In a free run,
-- moving right or down cannot improve the score until the leading edge
-- leaves a page. Full surfaces establish the layout; only smaller allocations
-- search for spare space in partially occupied pages.
local best_fit<const> = function(width, height, x_alignment, y_alignment, replaced, page_bound)
	local whole<const> = width * height >= 128 * 256
	local best_x, best_y, occupied
	local best = 33
	local y = 0
	while y + height <= vram_height do
		local x, next_y = 0, vram_height
		while x + width <= vram_width do
			local blocker<const> = blocker_at(x, y, width, height, replaced)
			if blocker then
				x = align_at_or_after(blocker.x + blocker.width, x_alignment)
				next_y = math.min(next_y, blocker.y + blocker.height)
			else
				if whole then return x, y end
				if not occupied then
					occupied = 0
					for i = 1, allocation_count do
						local slot<const> = allocations[i]
						if slot ~= replaced then occupied = occupied | slot.pages end
					end
				end
				local fresh = page_mask(x, y, width, height) & ~occupied
				if fresh == 0 then return x, y end
				local count = 0
				repeat
					fresh = fresh & (fresh - 1)
					count = count + 1
				until fresh == 0 or count == best
				if count < best then best_x, best_y, best = x, y, count end
				x = align_at_or_after((x | 127) + 1, x_alignment)
				next_y = math.min(next_y, (y | 255) + 1)
			end
		end
		y = align_at_or_after(next_y, y_alignment)
		-- A page-local V coordinate wraps at row 256. Skip the entire
		-- unusable tail, including when searching for a replacement.
		if page_bound and (y & 255) + height > 256 then y = (y | 255) + 1 end
	end
	return best_x, best_y
end

local place<const> = function(width, height, x_alignment, y_alignment, replaced, page_bound)
	local selected_x<const>, selected_y<const> = best_fit(width, height, x_alignment, y_alignment, replaced, page_bound)
	if not selected_x then return nil end
	local allocation = replaced
	if allocation == nil then
		local index<const> = allocation_count + 1
		allocation = { _allocation_index = index }
		allocations[index] = allocation
		allocation_count = index
	end
	allocation.x = selected_x
	allocation.y = selected_y
	allocation.width = width
	allocation.height = height
	allocation.pages = page_mask(selected_x, selected_y, width, height)
	return allocation
end

function vram.allocate(width, height, x_alignment, y_alignment, page_bound)
	return place(width, height, x_alignment, y_alignment, nil, page_bound)
end

function vram.reserve(x, y, width, height)
	if x < 0 or y < 0 or x + width > vram_width or y + height > vram_height then
		error('GX VRAM reservation exceeds the installed 1024x1024 word store.')
	end
	if blocker_at(x, y, width, height, nil) then
		error('GX VRAM reservation overlaps an owned region.')
	end
	local index<const> = allocation_count + 1
	local allocation<const> = {
		x = x,
		y = y,
		width = width,
		height = height,
		pages = page_mask(x, y, width, height),
		_allocation_index = index,
	}
	allocations[index] = allocation
	allocation_count = index
	return allocation
end

function vram.configure(framebuffer_count)
	allocation_count = 0
	local system_origin<const>, system_size<const> = system_vram_region()
	vram.reserve(
		system_origin & 0x0000ffff,
		system_origin >> 16,
		system_size & 0x0000ffff,
		system_size >> 16
	)
	local page_size<const> = gx_display.read_size_word()
	local page_width<const> = page_size & 0x0000ffff
	local page_height<const> = page_size >> 16
	local page_1<const> = vram.allocate(page_width, page_height, 1, 1)
	local page_2 = page_1
	if framebuffer_count == 2 then
		page_2 = vram.allocate(page_width, page_height, 1, 1)
	end
	vram.page_size = page_size
	vram.page_1 = page_1.x | (page_1.y << 16)
	vram.page_2 = page_2.x | (page_2.y << 16)
	return vram.page_1, vram.page_2, page_size
end

-- Reuses one cache allocation only when removing that allocation creates a
-- valid placement. Other retained allocations never need to be released just
-- to discover whether this replacement fits.
function vram.replace(allocation, width, height, x_alignment, y_alignment, page_bound)
	return place(width, height, x_alignment, y_alignment, allocation, page_bound)
end

function vram.release(allocation)
	local index<const> = allocation._allocation_index
	local last<const> = allocations[allocation_count]
	allocations[index] = last
	last._allocation_index = index
	allocations[allocation_count] = nil
	allocation_count = allocation_count - 1
	allocation._allocation_index = nil
end

return vram
