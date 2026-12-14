local rom<const> = require('bmsx/assets')
local theme<const> = require('theme')
local background<const> = require('background')
local story<const> = require('story')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local commands<const> = require('cartlib/gx/command_list')
local affine<const> = require('cartlib/gx/affine_batch')
local heading<const> = require('pietsona_font').heading
local smoothstep<const> = require('cartlib/easing').smoothstep
local timeline<const> = require('cartlib/timeline/timeline')

local title<const> = {}
local pages<const> = {
	{ edition = 'classic', bg = rom.image_titel_addr, label = heading('CLASSIC'), glint_x = 166, glint_y = 157 },
	{ edition = 'extended', bg = rom.image_titel_extended_addr, label = heading('EXTENDED'), glint_x = 173, glint_y = 148 },
}
local prompt<const> = { 'Ⓐ Start' }
local immediate<const> = { typed = false, snap = true }

-- Stagger the light flecks along the diagonal from the windows to the desks.
-- Both pages sample one clock, including when a slide reverses.
local light<const> = { 0xff08142c, 0xff102956, 0xff254581, 0xff427aba, 0xff93eaff }
local cycle<const> = 160
local draw_page<const> = function(draw, page, y, frame)
	local image<const>: *gx_image = page.bg
	commands.blit_offset_span(draw, image.tiles, 0, y, theme.white)
	draw:mode(gp0.draw_mode_blend_add)
	for i = 0, 15 do
		local age<const> = (frame+i*37)%cycle
		local glow<const> = 80-math.abs(age-80)
		local x<const> = 8+(i*73)%148+age//5
		local py<const> = y+74+(i*43)%132-age//3
		draw:semitransparent_rect(x,py,x+1,py+1,light[1+glow//17])
		if glow > 73 then
			draw:semitransparent_rect(x-1,py,x+2,py+1,light[2])
			draw:semitransparent_rect(x,py-2,x+1,py+3,light[2])
		end
	end
	local flash<const> = 10-math.abs(frame-50)
	if flash > 0 then
		local cx<const>, cy<const> = page.glint_x, y+page.glint_y
		local r<const> = flash//2
		local tint<const> = light[(flash+1)//2]
		draw:semitransparent_rect(cx-r,cy,cx+r+1,cy+1,tint)
		draw:semitransparent_rect(cx,cy-r,cx+1,cy+r+1,tint)
	end
	local label<const> = page.label
	local x<const> = 312-2*label.width
	draw:quad(x-6,y+130,320,y+130,x-14,y+152,320,y+152,theme.blue)
	draw:quad(x-12,y+130,x-9,y+130,x-20,y+152,x-17,y+152,theme.cyan)
	affine.glyph_span(draw,label,label.x_offsets,1,label.glyph_count,2,0,0,2,x,y+133,theme.white)
end

function title.draw(panel, draw)
	local offset<const> = panel.offset
	if offset < theme.height then draw_page(draw,pages[1],-offset,panel.frame) end
	if offset > 0 then draw_page(draw,pages[2],theme.height-offset,panel.frame) end

	-- The navigation strip stays fixed while the two title plates travel.
	draw:quad(0,214,119,214,0,234,109,234,theme.ink)
	draw:quad(0,214,32,214,0,234,22,234,theme.cyan)
	if panel.target == 0 then
		draw:triangle(7,221,19,221,13,228,theme.ink)
		pages[2].label:draw(draw,36,220,theme.white)
	else
		draw:triangle(7,227,19,227,13,220,theme.ink)
		pages[1].label:draw(draw,36,220,theme.white)
	end
	draw:quad(239,214,320,214,229,234,320,234,theme.blue)
	draw:quad(233,214,236,214,223,234,226,234,theme.cyan)
end

local slide<const> = {
	phase = 'presentation', frames = timeline.range(19), frame_duration = 20,
	apply = function(self, frame)
		local panel<const> = self.title_panel
		panel.offset = math.round(panel.start + (panel.target-panel.start)*smoothstep(frame/18))
	end,
}

local select_page<const> = function(self, index)
	if self.choice_index == index then return end
	self.choice_index = index
	local panel<const> = self.title_panel
	panel.start = panel.offset
	panel.target = (index-1)*theme.height
	self.timelines:play('title_slide')
	self:emit('menu.move')
end

title.state = {
	timelines = {
		title_slide = { def = slide, autoplay = false },
		title_light = { def = {
			phase = 'presentation', frames = timeline.range(cycle), frame_duration = 40,
			playback_mode = 'loop',
			apply = function(self, frame) self.title_panel.frame = frame end,
		} },
	},
	entering_state = function(self)
		self.background.owner.visible = false
		self.transition_visual.calendar.owner.visible = false
		atlas.load(rom.texture_title)
		self.choice_index = 1
		local panel<const> = self.title_panel
		panel.target = 0
		panel.offset = 0
		panel.owner.visible = true
		local hint<const> = self.text_prompt.text_component
		hint.background_color = nil
		hint:set_presentation_origin(278-theme.width/2,219-hint.attachment_oy)
		self.text_prompt:set_text(prompt, immediate)
	end,
	input_eval = 'first',
	input_event_handlers = {
		{ pattern = 'down[jp]', go = function(self) select_page(self, 2) end },
		{ pattern = 'up[jp]', go = function(self) select_page(self, 1) end },
		{ pattern = 'confirm[jp]', go = function(self)
			self:emit('menu.confirm')
			local page<const> = pages[self.choice_index]
			self.session.edition = page.edition
			self.session.node_id = story.title.next
			background.show(self.background, page.bg)
			return '/run_node'
		end },
	},
	exiting_state = function(self)
		self.timelines:stop('title_slide')
		self.title_panel.owner.visible = false
		local hint<const> = self.text_prompt.text_component
		hint:set_presentation_origin(0,0)
		hint.background_color = theme.black
		self.text_prompt:clear_text()
	end,
}

return title
