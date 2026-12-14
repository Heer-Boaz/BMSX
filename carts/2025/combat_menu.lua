local theme<const> = require('theme')
local heading<const> = require('pietsona_font').heading
local height<const> = require('game_text').height
local menu<const> = {}
local round<const> = heading('ROUND')
local finish<const> = heading('FINISH')
local command<const> = heading('COMMAND')
local attack<const> = heading('ALL OUT')
local red<const> = 0xffc42c47

-- A clock hand follows the text object's animated selection, including its
-- overshoot. The question and command deck never share a vertical anchor.
local draw_menu<const> = function(panel, draw)
	local accent<const> = panel.finish and theme.gold or theme.cyan
	local base<const> = panel.finish and red or theme.blue
	local edge<const> = panel.right
	local bottom<const> = panel.bottom
	draw:quad(0,20,edge,20,0,bottom,edge-12,bottom,theme.ink)
	draw:quad(0,7,78,7,0,24,69,24,accent)
	local title<const> = panel.finish and finish or round
	title:draw(draw,11,12,theme.ink)
	for i = 1, panel.count do
		local x<const> = 81 + 13*(i-1)
		local fill<const> = i == panel.index and theme.gold or (i < panel.index and accent or base)
		draw:quad(x+4,11,x+14,11,x,20,x+10,20,fill)
	end
	draw:quad(0,bottom,edge-12,bottom,0,bottom+2,edge-14,bottom+2,base)

	local y<const> = panel.list_y
	local center<const> = (y+210)/2
	draw:quad(26,y-10,320,y-10,26,220,320,220,theme.ink)
	draw:quad(35,y-10,320,y-10,34,y-8,320,y-8,accent)
	draw:quad(44,220,128,220,36,236,120,236,base)
	local label<const> = panel.finish and attack or command
	label:draw(draw,51,224,theme.white)
	local hand
	local choices<const> = panel.choices
	if choices.highlighted_line_index ~= nil then
		local top<const> = y + choices.highlight_anim_y
		local bottom_y<const> = top + choices.highlight_anim_h
		local cy<const> = (top+bottom_y)/2
		hand = (cy-center)*0.65
		draw:quad(51,top+2,320,top+2,45,bottom_y-2,320,bottom_y-2,base)
		draw:triangle(45,cy-6,54,cy,45,cy+6,theme.gold)
		draw:quad(236,220,320,220,228,237,320,237,theme.ink)
	end

	-- Faceted dial with quarter-hour indices.
	draw:quad(12,center-23,32,center-23,0,center-11,44,center-11,accent)
	draw:rect(0,center-11,44,center+11,accent)
	draw:quad(0,center+11,44,center+11,12,center+23,32,center+23,accent)
	draw:quad(13,center-20,31,center-20,2,center-9,42,center-9,theme.ink)
	draw:rect(2,center-9,42,center+9,theme.ink)
	draw:quad(2,center+9,42,center+9,13,center+20,31,center+20,theme.ink)
	draw:rect(21,center-20,23,center-16,accent)
	draw:rect(21,center+16,23,center+20,accent)
	draw:rect(2,center-1,6,center+1,accent)
	draw:rect(38,center-1,42,center+1,accent)
	draw:line(22,center,16,center-10,theme.white)
	if hand then
		draw:triangle(21,center-2,21,center+2,39,center+hand,theme.gold)
	end
	draw:rect(20,center-2,24,center+2,theme.white)
end

function menu.open(self, final)
	local panel<const> = self.stage.effects
	local main<const> = self.text_main
	local body<const> = main.text_component
	local choices<const> = self.text_choice
	local list<const> = choices.text_component
	local hint<const> = self.text_prompt.text_component
	panel.finish = final
	panel.count = final and 0 or #self.encounter.rounds
	panel.index = self.combat_round_index
	panel.choices = choices
	-- The text component centers its widest line in the layout rect.
	panel.right = math.max(160, body.layout_rect.right-2*body.layout_x+36)
	panel.bottom = 35+height(main)
	panel.list_y = 210-height(choices)
	body.background_color = nil
	choices.highlight_bg_color = final and red or theme.blue
	list.background_color = nil
	hint.background_color = nil
	body:set_presentation_origin(12-body.attachment_ox-body.layout_x,29-body.attachment_oy)
	list:set_presentation_origin(56-list.attachment_ox,panel.list_y-list.attachment_oy)
	hint:set_presentation_origin(273-theme.width/2,224-hint.attachment_oy)
	panel:set_draw_function(draw_menu)
	panel.owner.visible = true
end

function menu.close(self)
	local body<const> = self.text_main.text_component
	local list<const> = self.text_choice.text_component
	local hint<const> = self.text_prompt.text_component
	self.stage.effects.owner.visible = false
	body:set_presentation_origin(0,0)
	list:set_presentation_origin(0,0)
	hint:set_presentation_origin(0,0)
	body.background_color = theme.black
	self.text_choice.highlight_bg_color = theme.blue
	list.background_color = theme.black
	hint.background_color = theme.black
	body.color = theme.white
	list.color = theme.white
	hint.color = theme.white
end

return menu
