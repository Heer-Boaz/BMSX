local vram<const> = require('cartlib/gx/vram')
-- The cart runs at 320x240; configure starts from an empty store.
return {
	kind = 'unit',
	tests = {
		aligned_textures_fill_gaps_between_framebuffers_palette_rows_and_firmware = function()
			vram.configure(2)
			-- Two 320-wide framebuffers and two uneven neighbours fill the first row.
			local low<const> = vram.reserve(640, 0, 180, 99)
			vram.reserve(820, 0, 204, 240)
			local a<const> = vram.allocate(160, 96, 64, 16)
			assert(a.x == 640 and a.y == 112, 'the first texture did not fill the gap below the neighbours')
			-- A wider texture has to move below both buffers.
			local b<const> = vram.replace(a, 384, 96, 128, 16)
			assert(b.x == 0 and b.y == 240, 'the wider texture did not move below both framebuffers')
			assert(vram.replace(b, 1024, 1024, 1, 1) == nil, 'an oversized replacement was placed')
			-- A failed replacement leaves that space occupied.
			assert(vram.allocate(1024, 384, 1, 16).y == 336, 'a failed replacement released its space')
			vram.release(low)
			local page<const> = vram.allocate(128, 128, 128, 256)
			assert(page.x == 640 and page.y == 0, 'a released reservation was not reused for a page')
			local last<const> = vram.allocate(256, 128, 128, 256)
			assert(last.x == 0 and last.y == 768, 'the last page origin was not used')
			assert(vram.allocate(1024, 128, 1, 1) == nil, 'a full store still placed a texture')
		end,
		page_local_strips_can_end_at_a_boundary_but_never_wrap = function()
			vram.configure(2)
			vram.reserve(640, 0, 384, 240)
			vram.reserve(0, 273, 1024, 239)
			local strip<const> = vram.allocate(1024, 16, 128, 1, true)
			assert(strip.y == 240)
			assert(vram.replace(strip, 1024, 17, 128, 1, true).y == 256)
			vram.release(strip)
			assert(vram.allocate(1024, 17, 128, 1, true).y == 256)
		end,
		a_clut_and_a_cropped_texture_leave_all_full_page_origins_usable = function()
			vram.configure(2)
			-- The row fits below the framebuffers. The texture fits above the BIOS
			-- reservation, which already prevents a full page at that origin.
			local row<const> = vram.allocate(256, 1, 16, 1)
			local cropped<const> = vram.allocate(128, 193, 128, 256)
			local count = 0
			while vram.allocate(128, 256, 128, 256) do count = count + 1 end
			-- Of 32 pages, the two framebuffers intersect five and firmware intersects six.
			assert(count == 21, 'not every full page origin stayed usable')
			vram.release(row)
			vram.release(cropped)
			assert(vram.allocate(128, 256, 128, 256) == nil, 'releasing the row and texture opened a full page')
		end,
	},
}
