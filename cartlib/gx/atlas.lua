local gp0<const> = require('cartlib/gx/gp0')
local command_list<const> = require('cartlib/gx/command_list')
local imgdec<const> = require('cartlib/gx/imgdec')
local vram<const> = require('cartlib/gx/vram')

local atlas<const> = { residents = {}, placement_revision = 0, trace_uploads = false }
local oldest_resident
local newest_resident
local texture_page_span<const> = gp0.texture_page_span
local palette4_page_word_span<const> = texture_page_span >> 2
local palette4_clut_word_count<const> = 16

struct gx_page_placement
	page: word
	x: word
	y: word
end

-- Model IMGDEC streams are relative to their own descriptor. That address
-- identifies the texture even when the batch mixes several model assets.
struct model_texture
	stream_delta: word
	stream_words: word
	width: word
	height: word
end

local unlink_resident<const> = function(slot)
	local previous<const> = slot.previous
	local following<const> = slot.following
	if previous == nil then
		oldest_resident = following
	else
		previous.following = following
	end
	if following == nil then
		newest_resident = previous
	else
		following.previous = previous
	end
	slot.previous = nil
	slot.following = nil
end

local retain_recently_used<const> = function(slot)
	if slot == newest_resident then return end
	if slot.previous ~= nil or slot == oldest_resident then
		unlink_resident(slot)
	end
	slot.previous = newest_resident
	if newest_resident == nil then
		oldest_resident = slot
	else
		newest_resident.following = slot
	end
	newest_resident = slot
end

-- Draw code reads a texture's pages without asking the atlas. Mark them, so
-- that a draw from the texture names it instead of showing its successor.
local evict<const> = function(slot)
	unlink_resident(slot)
	local id<const> = slot.id
	atlas.residents[id] = nil
	slot.id = nil
	if slot.paged then
		slot.paged = nil
		local texture<const>: *gx_texture = id
		local placement: *gx_page_placement = id + sizeof(gx_texture)
		for _ = 1, texture.page_count do
			local page<const>: *gx_page = placement.page
			page.mode = gp0.absent_draw_mode
			placement = placement + sizeof(gx_page_placement)
		end
		atlas.placement_revision = atlas.placement_revision + 1
	end
	if slot.rows then
		vram.release(slot.rows)
		slot.rows = nil
	end
end

-- End a residency group without touching directly owned surfaces.
function atlas.release_cached()
	while oldest_resident do
		local slot<const> = oldest_resident
		evict(slot)
		vram.release(slot)
	end
end

-- Only occupied VRAM slots are indexed. Reuse the allocator's record when
-- replacing a texture; evicted descriptors live exclusively in ROM.
function atlas.allocate(width, height, alignment, align_y, page_bound)
	local slot = vram.allocate(width, height, alignment, align_y, page_bound)
	while slot == nil do
		local candidate = oldest_resident
		if candidate == nil then
			error('GX texture does not fit the installed 1024x1024 word store.')
		end
		while candidate do
			slot = vram.replace(candidate, width, height, alignment, align_y, page_bound)
			if slot then break end
			candidate = candidate.following
		end
		local removed<const> = slot or oldest_resident
		evict(removed)
		if not slot then
			vram.release(removed)
			slot = vram.allocate(width, height, alignment, align_y, page_bound)
		end
	end
	return slot
end

local allocate<const> = function(id, width, height, alignment, palette_rows)
	local page_bound<const> = palette_rows and height < texture_page_span
	local slot<const> = atlas.allocate(width, height, alignment, page_bound and 1 or texture_page_span, page_bound)
	-- Separate rows are wider than one 8-bit texture page. Admit the pair
	-- before publishing either allocation in the eviction chain.
	if palette_rows then slot.rows = atlas.allocate(256, palette_rows, 16, 1) end
	slot.id = id
	atlas.residents[id] = slot
	retain_recently_used(slot)
	return slot
end

local upload<const> = function(slot, stream, stream_words, width, height, texture_words, clut_words, clut, clut_size)
	if atlas.trace_uploads then
		print('cartlib.atlas.upload', os.clock(), stream, stream_words, texture_words, clut_words)
	end
	imgdec.upload(stream, stream_words, texture_words, clut_words,
		slot.x | (slot.y << 16), width | (height << 16), clut, clut_size)
end

function atlas.load_model(id)
	local resident<const> = atlas.residents[id]
	if resident then
		retain_recently_used(resident)
		return resident
	end
	if command_list.unsent() then
		error('A model texture cannot be loaded while a command list holds unsent packets: submit the list first.')
	end
	local image<const>: *model_texture = id
	local width<const>, height<const> = image.width, image.height
	local slot<const> = allocate(id, width, height, texture_page_span)
	upload(slot, id + image.stream_delta, image.stream_words, width, height, (width * height + 1) >> 1, 0, 0, 0)
	return slot
end

function atlas.load(id)
	local resident<const> = atlas.residents[id]
	if resident then
		retain_recently_used(resident)
		return resident
	end
	if command_list.unsent() then
		error("GX texture '" .. gp0.texture_name(id) .. "' cannot be loaded while a command list holds unsent packets: "
			.. 'submit the list first, as image.acquire does.')
	end
	local texture<const>: *gx_texture = id
	local width<const>, height<const> = texture.word_width, texture.height
	local indexed<const> = texture.mode == gp0.texture_mode_palette8
	local palette<const> = texture.mode == gp0.texture_mode_palette4
	local slot
	local clut, clut_word, clut_size = 0, 0, 0
	if indexed then
		local count<const> = texture.clut_words >> 7
		slot = allocate(id, width, height, texture_page_span >> 1, count)
		clut = gp0.pair16(slot.rows.x, slot.rows.y)
		clut_size = gp0.pair16(256, count)
	elseif palette then
		clut_size = gp0.pair16(palette4_clut_word_count, 1)
		local allocation_width = width
		if width < palette4_clut_word_count then allocation_width = palette4_clut_word_count end
		slot = allocate(id, allocation_width, height + 1, palette4_page_word_span)
		clut = slot.x | ((slot.y + height) << 16)
		clut_word = gp0.uv_clut(0, 0, slot.x, slot.y + height)
	else
		slot = allocate(id, width, height, texture_page_span)
	end

	slot.paged = true
	-- Publish before starting asynchronous IMGDEC. Cached packets only
	-- become stale if a live page word actually changed.
	local placement: *gx_page_placement = id + sizeof(gx_texture)
	local rows<const>: *word = id + sizeof(gx_texture) + texture.page_count * sizeof(gx_page_placement)
	local moved = false
	for index = 0, texture.page_count - 1 do
		local page<const>: *gx_page = placement.page
		local mode
		if indexed then
			mode = gp0.palette8_draw_mode(slot.x, placement.x, slot.y + placement.y, gp0.draw_mode_blend_half)
			clut_word = gp0.uv_clut(0, slot.y, slot.rows.x, slot.rows.y + rows[index])
		elseif palette then
			mode = gp0.palette4_draw_mode(slot.x, placement.x, slot.y + placement.y, gp0.draw_mode_blend_half)
		else
			mode = gp0.direct16_draw_mode(slot.x + placement.x, slot.y + placement.y, gp0.draw_mode_blend_half)
		end
		if page.mode ~= mode or page.clut ~= clut_word then
			page.mode = mode
			page.clut = clut_word
			moved = true
		end
		placement = placement + sizeof(gx_page_placement)
	end
	if moved then atlas.placement_revision = atlas.placement_revision + 1 end
	upload(slot, texture.stream, texture.stream_words, width, height, texture.texture_words, texture.clut_words, clut, clut_size)
	return slot
end

return atlas
