local layout<const> = require('pietsona_font').layout
local gp0<const> = require('cartlib/gx/gp0')
local box<const> = {}
local names<const> = {
	maya = layout('Maya'),
	sintigor = layout('Sintigor'),
	sint = layout('Sinterklaas'),
	vriendin = layout('Vriendin'),
	stem = layout('Een stem'),
}
local ink<const> = 0xff172441
local burgundy<const> = 0xff871d38
local glass<const> = 0xffedf1ff
local arrow<const> = { 0,1,2,3,3,2,1,0 }
local slide<const> = { 1, 0.64, 0.36, 0.16, 0.04, 0 }

-- Measure the complete page, not the prefix currently revealed by the typewriter.
local height<const> = function(text)
	local offsets<const> = text.wrapped_line_y_offsets
	return offsets[#offsets] + text.text_component.font.line_height
end

local position<const> = function(panel)
	local dy<const> = math.round((240-panel.top)*slide[panel.step])
	panel.offset = dy
	local body<const> = panel.body
	body:set_presentation_origin(27-body.attachment_ox-body.layout_x, panel.text_y+dy-body.attachment_oy)
	if panel.choices then
		local list<const> = panel.choices.text_component
		list:set_presentation_origin(0, panel.choice_top+8+dy-list.attachment_oy)
	end
end

function box.open(director, speaker, choosing)
	local panel<const> = director.dialogue_box
	local main<const> = director.text_main
	local body<const> = main.text_component
	local bottom = 231
	panel.choices = nil
	if choosing then
		local choices<const> = director.text_choice
		choices.text_component.background_color = nil
		panel.choices = choices
		panel.choice_top = bottom-height(choices)-16
		bottom = panel.choice_top-4
	end
	panel.name = names[speaker]
	local inset<const> = panel.name and 23 or 12
	local space<const> = math.max(choosing and 10 or 30, height(main))
	panel.bottom = bottom
	panel.top = bottom-space-inset-12
	panel.text_y = panel.top+inset
	panel.body = body
	body.background_color = nil
	body.color = ink
	panel.arrow_tick = 0
	panel.closing = false
	panel.step = panel.owner.visible and #slide or 1
	panel.owner.visible = true
	position(panel)
end

function box.advance(panel)
	if panel.closing then
		if panel.step <= 2 then return true end
		panel.step = panel.step-1
	else
		panel.step = panel.step+1
	end
	position(panel)
	return false
end

-- Combat and the title menu use the same text objects at their scene anchors.
function box.close(director)
	local panel<const> = director.dialogue_box
	panel.owner.visible = false
	panel.closing = false
	for i = 1, #director.texts do
		local text<const> = director.texts[i].text_component
		text:set_presentation_origin(0,0)
		text.background_color = p3_black_color
		text.color = p3_white_color
	end
end

-- Two half blends leave one quarter of the scene visible. Non-overlapping
-- strips keep the glass equally translucent all the way to the curved rim.
local window<const> = function(draw, top, bottom)
	draw:mode(gp0.draw_mode_blend_half)
	for pass = 1, 2 do
		draw:semitransparent_quad(16,top+4,304,top+4,13,top+13,307,top+13,glass)
		draw:semitransparent_rect(13,top+13,307,bottom-13,glass)
		draw:semitransparent_quad(13,bottom-13,307,bottom-13,16,bottom-4,304,bottom-4,glass)
		draw:semitransparent_quad(16,top+4,95,top,16,top+4,95,top+4,glass)
		draw:semitransparent_rect(95,top,225,top+4,glass)
		draw:semitransparent_quad(225,top,304,top+4,225,top+4,304,top+4,glass)
		draw:semitransparent_quad(16,bottom-4,95,bottom-4,16,bottom-4,95,bottom,glass)
		draw:semitransparent_rect(95,bottom-4,225,bottom,glass)
		draw:semitransparent_quad(225,bottom-4,304,bottom-4,225,bottom,304,bottom-4,glass)
	end
	local edge<const> = p3_white_color
	draw:line(16,top+4,95,top,edge)
	draw:line(95,top,225,top,edge)
	draw:line(225,top,304,top+4,edge)
	draw:line(16,bottom-4,95,bottom,edge)
	draw:line(95,bottom,225,bottom,edge)
	draw:line(225,bottom,304,bottom-4,edge)
	draw:line(16,top+4,13,top+13,edge)
	draw:line(13,top+13,13,bottom-13,edge)
	draw:line(13,bottom-13,16,bottom-4,edge)
	draw:line(304,top+4,307,top+13,edge)
	draw:line(307,top+13,307,bottom-13,edge)
	draw:line(307,bottom-13,304,bottom-4,edge)
end

function box.draw(panel, draw)
	local dy<const> = panel.offset
	local top<const> = panel.top+dy
	local bottom<const> = panel.bottom+dy
	window(draw,top,bottom)
	if panel.name then panel.name:draw(draw,24,top+8,burgundy) end
	local choices<const> = panel.choices
	if choices then
		local y<const> = panel.choice_top+dy
		draw:quad(18,y,311,y,10,231+dy,303,231+dy,p3_ink_color)
		draw:rect(20,y,310,y+2,p3_cyan_color)
		if choices.highlighted_line_index ~= nil then
			local center<const> = y+8+choices.highlight_anim_y+choices.highlight_anim_h/2
			draw:triangle(20,center-5,28,center,20,center+5,p3_gold_color)
		end
	elseif panel.arrow_tick > 0 and not panel.closing then
		local y<const> = bottom-17+arrow[(panel.arrow_tick-1)//4+1]
		draw:rect(291,y,294,y+6,ink)
		draw:triangle(287,y+4,298,y+4,292,y+10,ink)
	end
end

return box
