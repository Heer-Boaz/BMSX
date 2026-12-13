local gp0<const> = require('cartlib/gx/gp0')
local imgdec<const> = require('cartlib/gx/imgdec')
local rom_dir<const> = require('cartlib/rom_dir')
local vram<const> = require('cartlib/gx/vram')

local atlas<const> = { placement_revision = 0, trace_uploads = false }
local atlas_by_id<const> = {}
local oldest_resident
local newest_resident
local texture_page_span<const> = gp0.texture_page_span
local palette4_page_word_span<const> = texture_page_span >> 2
local palette4_clut_word_count<const> = 16

atlas.fixed_direct16 = {
	mode = gp0.texture_mode_direct16,
	x = 0,
	y = 0,
	_draw_mode_span_bindings = {},
}
local refresh_direct16_source<const> = function(texture, source)
	local source_x<const> = texture.x + source.source_x
	local source_y<const> = texture.y + source.source_y
	source._blit_draw_mode = gp0.direct16_draw_mode(
		source_x, source_y, gp0.draw_mode_blend_half)
	source._blit_uv_word = gp0.uv(source_x, source_y)
	source._quad_uv1 = gp0.uv_texpage(source_x + source.width - 1, source_y, source._blit_draw_mode)
	source._quad_uv2 = gp0.uv(source_x, source_y + source.height - 1)
	source._quad_uv3 = gp0.uv(source_x + source.width - 1, source_y + source.height - 1)
end

local refresh_indexed_source<const> = function(texture, source)
	local source_x<const> = source.source_x
	local source_y<const> = texture.y + source.source_y
	if texture.mode == gp0.texture_mode_palette8 then
		source._blit_draw_mode = gp0.palette8_draw_mode(texture.x, source_x, source_y, gp0.draw_mode_blend_half)
		source.clut = gp0.uv_clut(0, 0, texture.clut_x, texture.clut_y + source.clut_row)
	else
		source._blit_draw_mode = gp0.palette4_draw_mode(texture.x, source_x, source_y, gp0.draw_mode_blend_half)
		source.clut = gp0.uv_clut(0, 0, texture.clut_x, texture.clut_y)
	end
	source._blit_uv_word = gp0.uv(source_x, source_y) | source.clut
	source._quad_uv1 = gp0.uv_texpage(source_x + source.width - 1, source_y, source._blit_draw_mode)
	source._quad_uv2 = gp0.uv(source_x, source_y + source.height - 1)
	source._quad_uv3 = gp0.uv(source_x + source.width - 1, source_y + source.height - 1)
end

local refresh_draw_mode_span_binding<const> = function(binding)
	local sources<const> = binding.sources
	local source<const> = sources[1]
	local draw_mode<const> = source._blit_draw_mode
	for source_index = 2, binding.source_count do
		if sources[source_index]._blit_draw_mode ~= draw_mode then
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
	elseif mode == gp0.texture_mode_palette8 then
		x_alignment = texture_page_span >> 1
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
		_sources = {},
		_source_count = 0,
		_draw_mode_span_bindings = {},
	}
	return resolved
end

function atlas.resolve(atlas_id)
	local texture<const> = atlas_by_id[atlas_id]
	if texture then return texture end
	local resource<const> = rom_dir.texture(atlas_id)
	local meta<const> = resource.texturemeta
	local resolved<const> = atlas.create(resource.addr, resource.len >> 2, meta.mode, meta.word_width, meta.height,
		meta.texture_word_count, meta.clut_word_count)
	atlas_by_id[atlas_id] = resolved
	return resolved
end

-- Resolved images retain placement-dependent packet words. Texture admission
-- refreshes those words once, before IMGDEC starts, so every renderer consumes
-- the newly published destination directly without rebuilding page or CLUT
-- state for each draw.
function atlas.bind_source(texture, source)
	local source_count<const> = texture._source_count + 1
	texture._source_count = source_count
	texture._sources[source_count] = source
	if texture.mode ~= gp0.texture_mode_direct16 then
		refresh_indexed_source(texture, source)
	else
		refresh_direct16_source(texture, source)
	end
end

-- Fixed BIOS atlas sources are admitted once and never need a relocation
-- reverse-list entry.
function atlas.bind_fixed_source(texture, source)
	refresh_direct16_source(texture, source)
end

-- A draw-mode span binding retains the sources consumed by one packet run.
-- Texture relocation refreshes the binding after its source words, so the
-- renderer can select a uniform state writer once per run instead of comparing
-- state for every packet. Spans crossing texture pages retain the stateful
-- writer when a resident atlas is relocated.
function atlas.bind_draw_mode_span(binding)
	local textures<const> = {}
	local texture_count = 0
	local sources<const> = binding.sources
	for source_index = 1, binding.source_count do
		local texture<const> = sources[source_index]._texture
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
	local clut, clut_size = 0, 0
	local refresh_source = refresh_direct16_source
	if texture.mode == gp0.texture_mode_palette4 then
		local clut_destination<const> = allocation.x | ((allocation.y + texture.height) << 16)
		local clut_y<const> = clut_destination >> 16
		moved = moved or texture.clut_y ~= clut_y
		texture.clut_x = allocation.x
		texture.clut_y = clut_y
		clut = clut_destination
		clut_size = gp0.pair16(palette4_clut_word_count, 1)
		refresh_source = refresh_indexed_source
	elseif texture.mode == gp0.texture_mode_palette8 then
		local rows<const> = texture._clut_allocation
		moved = moved or texture.clut_x ~= rows.x or texture.clut_y ~= rows.y
		texture.clut_x = rows.x
		texture.clut_y = rows.y
		clut = rows.x | (rows.y << 16)
		clut_size = gp0.pair16(rows.width, rows.height)
		refresh_source = refresh_indexed_source
	end
	local sources<const> = texture._sources
	for source_index = 1, texture._source_count do
		refresh_source(texture, sources[source_index])
	end
	local span_bindings<const> = texture._draw_mode_span_bindings
	for binding_index = 1, #span_bindings do
		refresh_draw_mode_span_binding(span_bindings[binding_index])
	end
	if moved and texture._source_count ~= 0 then
		atlas.placement_revision = atlas.placement_revision + 1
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
		clut, clut_size)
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

local retire<const> = function(texture)
	unlink_resident(texture)
	texture._allocation = nil
	if texture._clut_allocation then
		vram.release(texture._clut_allocation)
		texture._clut_allocation = nil
	end
end

local evict_oldest<const> = function()
	local texture<const> = oldest_resident
	if texture == nil then
		error('GX texture does not fit the installed 1024x1024 word store.')
	end
	vram.release(texture._allocation)
	retire(texture)
end

local replace_resident_allocation<const> = function(width, height, align_x, align_y)
	local texture = oldest_resident
	while texture ~= nil do
		local next_texture<const> = texture._resident_next
		local allocation<const> = vram.replace(
			texture._allocation,
			width, height, align_x, align_y
		)
		if allocation ~= nil then
			retire(texture)
			return allocation
		end
		texture = next_texture
	end
	return nil
end

-- A scene's non-evictable working storage competes with named images
-- for the same VRAM. Drop cached images only on an actual placement miss.
-- The caller releases its own workspace via vram.release.
function atlas.allocate(width, height, align_x, align_y)
	local allocation = vram.allocate(width, height, align_x, align_y)
	while allocation == nil do
		allocation = replace_resident_allocation(width, height, align_x, align_y)
		if allocation == nil then
			evict_oldest()
			allocation = vram.allocate(width, height, align_x, align_y)
		end
	end
	return allocation
end

-- Embedded model images and named atlas assets share residency and eviction.
function atlas.admit(texture)
	if texture._allocation then
		retain_recently_used(texture)
		return
	end
	local allocation<const> = atlas.allocate(texture._allocation_width, texture._allocation_height,
		texture._x_alignment, texture_page_span)
	texture._allocation = allocation
	-- A 256-colour row is wider than a whole 8-bit texture page. Place
	-- rows independently in VRAM gaps, but evict them with their owner.
	if texture.mode == gp0.texture_mode_palette8 then
		local height<const> = texture.clut_word_count >> 7
		texture._clut_allocation = atlas.allocate(256, height, 16, 1)
	end
	retain_recently_used(texture)
	load_texture(texture, allocation)
end

function atlas.load(atlas_id)
	atlas.admit(atlas.resolve(atlas_id))
end

return atlas
