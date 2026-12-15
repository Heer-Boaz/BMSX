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

-- First fit in (y, x) order. A blocker covers every candidate up to
-- its right edge. If that exhausts the row, the same blockers still cover
-- those intervals until the first of their bottom edges is reached.
local first_fit<const> = function(width, height, x_alignment, y_alignment, replaced)
	local y = 0
	while y + height <= vram_height do
		local x, next_y = 0, vram_height
		while x + width <= vram_width do
			local blocker<const> = blocker_at(x, y, width, height, replaced)
			if not blocker then return x, y end
			x = align_at_or_after(blocker.x + blocker.width, x_alignment)
			next_y = math.min(next_y, blocker.y + blocker.height)
		end
		y = align_at_or_after(next_y, y_alignment)
	end
end

local place<const> = function(width, height, x_alignment, y_alignment, replaced)
	local selected_x<const>, selected_y<const> = first_fit(width, height, x_alignment, y_alignment, replaced)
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
	return allocation
end

function vram.allocate(width, height, x_alignment, y_alignment)
	return place(width, height, x_alignment, y_alignment, nil)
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
function vram.replace(allocation, width, height, x_alignment, y_alignment)
	return place(width, height, x_alignment, y_alignment, allocation)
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
