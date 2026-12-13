local heading<const> = require('pietsona_font').heading
local box<const> = {}
local tabs<const> = {
	maya = heading('MAYA'),
	sintigor = heading('SINTIGOR'),
	sint = heading('SINTERKLAAS'),
	vriendin = heading('VRIENDIN'),
	stem = heading('EEN STEM'),
	choice = heading('JOUW KEUZE'),
}

-- Measure the complete page, not the prefix currently revealed by the typewriter.
local height<const> = function(text)
	local offsets<const> = text.wrapped_line_y_offsets
	return offsets[#offsets] + text.text_component.font.line_height
end

function box.open(director, speaker, choosing)
	local panel<const> = director.dialogue_box
	local main<const> = director.text_main
	local body<const> = main.text_component
	local prompt<const> = director.text_prompt.text_component
	local bottom = 208
	panel.choices = nil
	if choosing then
		local choices<const> = director.text_choice
		local list<const> = choices.text_component
		local top<const> = bottom - height(choices)
		list.background_color = nil
		list:set_presentation_origin(0, top-list.attachment_oy)
		panel.choices = choices
		panel.choice_top = top-6
		bottom = top-12
		panel.page_count = 0
	else
		panel.page_count = #director.pages
		panel.page = director.page_index
	end
	local top<const> = bottom - (choosing and height(main) or math.max(30, height(main)))
	body.background_color = nil
	body:set_presentation_origin(30-body.attachment_ox-body.layout_x, top-body.attachment_oy)
	prompt.background_color = nil
	prompt:set_presentation_origin(102, 222-prompt.attachment_oy)
	panel.top = top - (choosing and 8 or 12)
	panel.tab = tabs[speaker]
	panel.owner.visible = true
end

-- The combat HUD and title menu use the same text objects at their scene anchors.
function box.close(director)
	director.dialogue_box.owner.visible = false
	for i = 1, #director.texts do
		local text<const> = director.texts[i].text_component
		text:set_presentation_origin(0,0)
		text.background_color = p3_black_color
	end
end

function box.draw(panel, draw)
	local top<const> = panel.top
	local accent<const> = panel.accent
	draw:quad(18,top+3,320,top+3,0,222,302,222,p3_blue_color)
	draw:quad(15,top,320,top,0,218,305,218,p3_ink_color)
	draw:quad(15,top,20,top,0,218,5,218,p3_cyan_color)
	draw:rect(18,top,18+302*accent,top+2,p3_cyan_color)
	local tab<const> = panel.tab
	if tab then
		local edge<const> = 49+tab.width
		draw:quad(26,top-13,edge,top-13,16,top+5,edge-10,top+5,p3_cyan_color)
		draw:quad(edge+3,top-13,edge+8,top-13,edge-7,top+5,edge-2,top+5,p3_gold_color)
		tab:draw(draw,32,top-8,p3_ink_color)
	else
		draw:quad(18,top-3,54,top-3,15,top+3,51,top+3,p3_gold_color)
	end
	local choices<const> = panel.choices
	if choices then
		local y<const> = panel.choice_top
		draw:rect(24,y,296,214,0xff123361)
		draw:rect(24,y-2,296,y-1,p3_cyan_color)
		if choices.highlighted_line_index ~= nil then
			local center<const> = y+6+choices.highlight_anim_y+choices.highlight_anim_h/2
			draw:triangle(16,center-5,24,center,16,center+5,p3_gold_color)
		end
	end
	for i = 1, panel.page_count do
		local x<const> = 25+10*(i-1)
		draw:quad(x,213,x+7,213,x-2,217,x+5,217,i == panel.page and p3_gold_color or p3_blue_color)
	end
	draw:quad(216,218,305,218,206,236,295,236,p3_blue_color)
	draw:quad(210,218,214,218,200,236,204,236,p3_gold_color)
end

return box
