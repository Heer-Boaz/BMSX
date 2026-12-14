local theme<const> = require('theme')
local layout<const> = require('pietsona_font').layout
local gp0<const> = require('cartlib/gx/gp0')
local rows<const> = require('stat_rows')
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
local height<const> = require('game_text').height

function box.slide(director, fraction)
	local panel<const> = director.dialogue_box
	local dy<const> = math.round((240-panel.top)*fraction)
	panel.offset = dy
	local body<const> = panel.body
	body:set_presentation_origin(27-body.attachment_ox-body.layout_x, panel.text_y+dy-body.attachment_oy)
	if panel.choices then
		local list<const> = panel.choices.text_component
		list:set_presentation_origin(0, panel.choice_top+8+dy-list.attachment_oy)
	end
end

function box.layout(director, speaker, choices)
	local panel<const> = director.dialogue_box
	local main<const> = director.text_main
	local body<const> = main.text_component
	local bottom = 231
	panel.choices = choices
	if choices then
		choices.text_component.background_color = nil
		panel.choice_top = bottom-height(choices)-16
		bottom = panel.choice_top-4
	end
	panel.name = names[speaker]
	local inset<const> = panel.name and 23 or 12
	local space<const> = math.max(choices and 10 or 30, height(main))
	panel.bottom = bottom
	panel.top = bottom-space-inset-12
	panel.text_y = panel.top+inset
	panel.body = body
	director.skip_hint.visible = main:is_typing()
	body.background_color = nil
	body.color = ink
	panel.owner.visible = true
end

-- Combat and the title menu use the same text objects at their scene anchors.
function box.close(director)
	local panel<const> = director.dialogue_box
	director.skip_hint.visible = false
	panel.owner.visible = false
	panel.rewards = nil
	panel.stat_frame = nil
	panel.body:set_presentation_origin(0,0)
	panel.body.background_color = theme.black
	panel.body.color = theme.white
	if panel.choices then
		local list<const> = panel.choices.text_component
		list:set_presentation_origin(0,0)
		list.background_color = theme.black
		panel.choices:clear_text()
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
		draw:semitransparent_quad(95,top,225,top,16,top+4,304,top+4,glass)
		draw:semitransparent_quad(16,bottom-4,304,bottom-4,95,bottom,225,bottom,glass)
	end
	local edge<const> = theme.white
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
	if panel.stat_frame then
		rows.draw(draw,panel.rewards,panel.stat_frame,172,top-28*#panel.rewards,150)
	end
	if panel.name then panel.name:draw(draw,24,top+8,burgundy) end
	local choices<const> = panel.choices
	if choices then
		local y<const> = panel.choice_top+dy
		draw:quad(18,y,311,y,10,231+dy,303,231+dy,theme.ink)
		draw:rect(20,y,310,y+2,theme.cyan)
		if choices.highlighted_line_index ~= nil then
			local center<const> = y+8+choices.highlight_anim_y+choices.highlight_anim_h/2
			draw:triangle(20,center-5,28,center,20,center+5,theme.gold)
		end
	elseif panel.arrow_y then
		local y<const> = bottom-17+panel.arrow_y
		draw:rect(291,y,294,y+6,ink)
		draw:triangle(287,y+4,298,y+4,292,y+10,ink)
	end
end

return box
