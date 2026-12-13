screen_width = 320
screen_height = 240

local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')

p3_gold_color = 0xffffce59
p3_blue_color = 0xff1247cc
p3_cyan_color = 0xff52dbfa
p3_ink_color = 0xff00183e
p3_white_color = 0xffffffff
p3_black_color = 0xff000000

local instant_choice_text<const> = { typed = false, snap = true }
function set_choice_options(self, options)
	local lines<const> = self.choice_lines
	for i = 1, #options do lines[i] = options[i].label end
	for i = #lines, #options+1, -1 do lines[i] = nil end
	self.choice_index = 1
	self.text_choice:set_text(lines, instant_choice_text)
end

function clear_texts(texts)
	for i = 1, #texts do
		texts[i]:clear_text()
	end
end

function apply_background(background, id)
	-- Combat can evict a hidden background, even if the story resumes on
	-- the same image. A visible image was already admitted at the swap.
	if id == nil or (background.owner.visible and background.imgid == id) then
		return
	end
	-- Loading the next atlas can evict the visible one. Admit it at the image swap.
	atlas.load(image.atlas_id(id))
	background:set_imgid(id)
end

function show_background(background, id)
	apply_background(background, id)
	background.owner.visible = true
	background.color = p3_white_color
	return background
end

function reset_text_colors(owner)
	owner.text_main.text_component.color = p3_white_color
	owner.text_choice.text_component.color = p3_white_color
	owner.text_prompt.text_component.color = p3_white_color
end

function hide_transition_layers(transition_visual)
	local overlay<const> = transition_visual.overlay
	overlay.owner.visible = false
	overlay.color = 0
	overlay.blend_color = 0
	for i = 1, #transition_visual.panels do
		local panel<const> = transition_visual.panels[i]
		panel.owner.visible = false
		panel.color = 0
	end
	local accent<const> = transition_visual.accent
	accent.owner.visible = false
	accent.color = 0
end
