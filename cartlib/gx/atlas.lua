local gp0<const> = require('cartlib/gx/gp0')
local imgdec<const> = require('cartlib/gx/imgdec')
local vram<const> = require('cartlib/gx/vram')

local atlas<const> = { placement_revision = 0, trace_uploads = false }
local atlas_by_id<const> = {}
local oldest_resident
local newest_resident
local texture_page_span<const> = gp0.texture_page_span
local palette4_page_word_span<const> = texture_page_span >> 2
local palette4_clut_word_count<const> = 16

struct gx_texture
	stream: word
	stream_words: word
	mode: word
	word_width: word
	height: word
	texture_words: word
	clut_words: word
	page_count: word
end

struct gx_page_placement
	page: word
	x: word
	y: word
end

local refresh_draw_mode_span_binding<const> = function(binding)
	local sources<const> = binding.sources
	local source<const>: *gx_image = sources[1]
	local first<const>: *gx_page = source.page
	for index = 2, binding.source_count do
		local item<const>: *gx_image = sources[index]
		local page<const>: *gx_page = item.page
		if page.mode ~= first.mode or page.clut ~= first.clut then
			binding.writer = binding.per_source_writer
			binding.uniform_draw_mode_source = nil
			return
		end
	end
	binding.writer = binding.uniform_writer
	binding.uniform_draw_mode_source = source
end

-- Semantic texture identity survives until residency admission. Admission
-- publishes the selected raw placement before programming IMGDEC; rendering
-- may therefore observe old, partial or uninitialized VRAM while transfer is
-- still in flight.

function atlas.create(source_addr, stream_word_count, mode, word_width, height, texture_word_count, clut_word_count)
	local allocation_width = word_width
	local allocation_height = height
	local x_alignment = texture_page_span
	if mode == gp0.texture_mode_palette4 then
		if allocation_width < palette4_clut_word_count then
			allocation_width = palette4_clut_word_count
		end
		allocation_height = allocation_height + 1
		x_alignment = palette4_page_word_span
	end
	local resolved<const> = {
		source_addr = source_addr,
		stream_word_count = stream_word_count,
		texture_word_count = texture_word_count,
		clut_word_count = clut_word_count,
		mode = mode,
		word_width = word_width,
		height = height,
		x = 0,
		y = 0,
		clut_x = 0,
		clut_y = 0,
		_allocation_width = allocation_width,
		_allocation_height = allocation_height,
		_x_alignment = x_alignment,
		_allocation = nil,
		page_count = 0,
		_draw_mode_span_bindings = {},
	}
	return resolved
end

function atlas.resolve(atlas_id)
	local texture<const> = atlas_by_id[atlas_id]
	if texture then return texture end
	local record<const>: *gx_texture = atlas_id
	local resolved<const> = atlas.create(record.stream, record.stream_words, record.mode, record.word_width,
		record.height, record.texture_words, record.clut_words)
	resolved.page_count = record.page_count
	resolved.pages = atlas_id + sizeof(gx_texture)
	atlas_by_id[atlas_id] = resolved
	return resolved
end

function atlas.bind_draw_mode_span(binding)
	local textures<const> = {}
	local texture_count = 0
	local sources<const> = binding.sources
	for source_index = 1, binding.source_count do
		local source<const>: *gx_image = sources[source_index]
		if source.texture ~= 0 then
			local texture<const> = atlas.resolve(source.texture)
			local texture_index = 1
			while texture_index <= texture_count and textures[texture_index] ~= texture do
				texture_index = texture_index + 1
			end
			if texture_index > texture_count then
				texture_count = texture_index
				textures[texture_index] = texture
				local bindings<const> = texture._draw_mode_span_bindings
				bindings[#bindings + 1] = binding
			end
		end
	end
	binding.textures = textures
	binding.texture_count = texture_count
	refresh_draw_mode_span_binding(binding)
end

function atlas.unbind_draw_mode_span(binding)
	local textures<const> = binding.textures
	for texture_index = 1, binding.texture_count do
		local bindings<const> = textures[texture_index]._draw_mode_span_bindings
		for binding_index = 1, #bindings do
			if bindings[binding_index] == binding then
				bindings[binding_index] = bindings[#bindings]
				bindings[#bindings] = nil
				break
			end
		end
	end
end

local load_texture<const> = function(texture, allocation)
	local destination<const> = allocation.x | (allocation.y << 16)
	local moved = texture.x ~= allocation.x or texture.y ~= allocation.y
	texture.x = allocation.x
	texture.y = allocation.y
	local clut = 0
	if texture.mode == gp0.texture_mode_palette4 then
		local clut_destination<const> = allocation.x | ((allocation.y + texture.height) << 16)
		local clut_y<const> = clut_destination >> 16
		moved = moved or texture.clut_y ~= clut_y
		texture.clut_x = allocation.x
		texture.clut_y = clut_y
		clut = clut_destination
	end
	-- Both allocation paths align to 256 texels. Only the page and CLUT
	-- change; publish them before spans and cached packet projections.
	if moved and texture.page_count ~= 0 then
		local placement: *gx_page_placement = texture.pages
		local palette<const> = texture.mode == gp0.texture_mode_palette4
		local clut_word<const> = gp0.uv_clut(0, 0, texture.clut_x, texture.clut_y)
		for _ = 1, texture.page_count do
			local page<const>: *gx_page = placement.page
			if palette then
				page.mode = gp0.palette4_draw_mode(allocation.x, placement.x, allocation.y + placement.y, gp0.draw_mode_blend_half)
				page.clut = clut_word
			else
				page.mode = gp0.direct16_draw_mode(allocation.x + placement.x, allocation.y + placement.y, gp0.draw_mode_blend_half)
			end
			placement = placement + sizeof(gx_page_placement)
		end
		atlas.placement_revision = atlas.placement_revision + 1
	end
	local span_bindings<const> = texture._draw_mode_span_bindings
	for binding_index = 1, #span_bindings do
		refresh_draw_mode_span_binding(span_bindings[binding_index])
	end
	-- Report actual atlas admissions, not draws from already resident textures.
	if atlas.trace_uploads then
		print('cartlib.atlas.upload', os.clock(), texture.source_addr,
			texture.stream_word_count, texture.texture_word_count, texture.clut_word_count)
	end
	imgdec.upload(
		texture.source_addr,
		texture.stream_word_count,
		texture.texture_word_count,
		texture.clut_word_count,
		destination,
		texture.word_width | (texture.height << 16),
		clut)
end

local unlink_resident<const> = function(texture)
	local previous<const> = texture._resident_previous
	local next_texture<const> = texture._resident_next
	if previous == nil then
		oldest_resident = next_texture
	else
		previous._resident_next = next_texture
	end
	if next_texture == nil then
		newest_resident = previous
	else
		next_texture._resident_previous = previous
	end
	texture._resident_previous = nil
	texture._resident_next = nil
end

local retain_recently_used<const> = function(texture)
	if texture == newest_resident then return end
	if texture._resident_previous ~= nil or texture == oldest_resident then
		unlink_resident(texture)
	end
	texture._resident_previous = newest_resident
	if newest_resident == nil then
		oldest_resident = texture
	else
		newest_resident._resident_next = texture
	end
	newest_resident = texture
end

local evict_oldest<const> = function()
	local texture<const> = oldest_resident
	if texture == nil then
		error('GX texture does not fit the installed 1024x1024 word store.')
	end
	unlink_resident(texture)
	vram.release(texture._allocation)
	texture._allocation = nil
end

local replace_resident_allocation<const> = function(replacement)
	local texture = oldest_resident
	while texture ~= nil do
		local next_texture<const> = texture._resident_next
		local allocation<const> = vram.replace(
			texture._allocation,
			replacement._allocation_width,
			replacement._allocation_height,
			replacement._x_alignment,
			texture_page_span
		)
		if allocation ~= nil then
			unlink_resident(texture)
			texture._allocation = nil
			return allocation
		end
		texture = next_texture
	end
	return nil
end

-- Embedded model images and named atlas assets share residency and eviction.
function atlas.admit(texture)
	local allocation = texture._allocation
	if allocation ~= nil then
		retain_recently_used(texture)
		return
	end
	allocation = vram.allocate(
		texture._allocation_width,
		texture._allocation_height,
		texture._x_alignment,
		texture_page_span
	)
	while allocation == nil do
		allocation = replace_resident_allocation(texture)
		if allocation == nil then
			evict_oldest()
			allocation = vram.allocate(
				texture._allocation_width,
				texture._allocation_height,
				texture._x_alignment,
				texture_page_span
			)
		end
	end
	texture._allocation = allocation
	retain_recently_used(texture)
	load_texture(texture, allocation)
end

function atlas.load(atlas_id)
	atlas.admit(atlas.resolve(atlas_id))
end

return atlas
