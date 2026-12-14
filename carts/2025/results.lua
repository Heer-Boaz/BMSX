local theme<const> = require('theme')
local typography<const> = require('pietsona_font')
local layout<const> = typography.layout
local smoothstep<const> = require('cartlib/easing').smoothstep
local timeline<const> = require('cartlib/timeline/timeline')
local color<const> = require('cartlib/color')
local results<const> = {}

local combat_results_maya_order<const> = 900
local combat_results_fade_out_frames<const> = 10
local combat_results_fade_in_frames<const> = 15

local title<const> = typography.heading('COMBAT RESULTS')
local confirm<const> = layout('Ⓐ NEXT')
local names<const> = {
	planning = layout('Planning'), rust = layout('Rust'),
	opdekin = layout('Op-de-kin'), makeup = layout('Make-up'),
}
local amounts<const> = {
	[-1] = layout('-1'), [1] = layout('+1'), [2] = layout('+2'), [3] = layout('+3'),
}
local loss<const> = 0xffff866b
local row_start<const> = 3
local row_stride<const> = 3

local enter<const> = function(target, frame)
	local panel<const> = target.stage.results
	panel.frame = frame
	panel.open = smoothstep(frame/6)
	local slide<const> = smoothstep(frame / (combat_results_fade_in_frames - 1))
	local maya<const> = target.stage.maya_b
	maya:set_presentation_origin(panel.start_x + (panel.end_x - panel.start_x)*slide, maya.presentation_oy)
	local elapsed<const> = frame - row_start
	if elapsed >= 0 and elapsed % row_stride == 0 then
		local row<const> = elapsed // row_stride + 1
		if row <= #panel.rewards and panel.rewards[row].add > 0 then
			target:emit('combat.stat.up')
		end
	end
end

local leave<const> = function(stage, open)
	stage.results.open = open
	stage.maya_b.color = color.mix_rgb_with_alpha(theme.black, theme.white, math.round(open * 255), 1)
end

function results.register_states(states)
	states.combat_results_fade_in = {
		timelines = {
			combat_results_fade_in = {
				def = { phase = 'presentation', frames = timeline.range(combat_results_fade_in_frames), apply = enter },
				on_finished = '/combat_results',
			},
		},
		entering_state = function(self)
			self:emit('combat.results')
			local panel<const> = self.stage.results
			panel.rewards = self.rewards
			panel.owner.visible = true
			local maya<const> = self.stage.maya_b
			panel.start_x = (theme.width - self.stage.maya_b_width) / 2 - maya.attachment_ox
			panel.end_x = -self.stage.maya_b_width
			maya:set_presentation_order(combat_results_maya_order - maya.order)
			maya:set_presentation_affine(1, 0, 0, 1, panel.start_x, -self.stage.maya_b_height)
		end,
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_results' } },
	}

	states.combat_results = {
		entering_state = function(self)
			self.skip_hint.visible = false
			local panel<const> = self.stage.results
			panel.open = 1
			panel.frame = combat_results_fade_in_frames - 1
			self.stage.maya_b:set_presentation_origin(panel.end_x, -self.stage.maya_b_height)
		end,
		input_event_handlers = { { pattern = 'confirm[jp]', go = '/combat_results_fade_out' } },
	}

	states.combat_results_fade_out = {
		entering_state = function(self) self.skip_hint.visible = true end,
		timelines = {
			combat_results_fade_out = {
				target_path = { 'stage' },
				def = {
					phase = 'presentation', frames = timeline.range(combat_results_fade_out_frames),
					tracks = {{
						kind = 'value', interpolation = 'cubic', apply = leave,
						keys = {
							{ frame = 0, value = 1, leave_tangent = 0 },
							{ frame = combat_results_fade_out_frames - 1, value = 0, arrive_tangent = 0 },
						},
					}},
				},
				on_finished = '/combat_done',
			},
		},
		input_event_handlers = { { pattern = 'b[jp]', go = '/combat_done' } },
		exiting_state = function(self)
			self.skip_hint.visible = false
			self.stage.results.owner.visible = false
			self.stage.maya_b.owner.visible = false
			self.stage.maya_b:set_presentation_order(0)
		end,
	}
end

function results.draw(panel, draw)
	local open<const> = panel.open
	local x<const> = (open - 1)*400
	-- Stacked slanted sheets sweep behind Maya, then carry the rows offscreen.
	draw:quad(x,0,x+400,0,x-80,240,x+320,240,theme.blue)
	draw:quad(x,0,x+245,0,x-80,240,x+165,240,theme.ink)
	draw:quad(x+249,0,x+257,0,x+169,240,x+177,240,theme.cyan)
	draw:quad(x,27,x+175,27,x-10,52,x+165,52,theme.cyan)
	draw:quad(x+180,27,x+186,27,x+170,52,x+176,52,theme.gold)
	title:draw(draw,x+22,36,theme.ink)
	for i = 1, #panel.rewards do
		local age<const> = panel.frame - row_start - (i-1)*row_stride
		if age >= 0 then
			local left<const> = age >= 2 and x+14 or x+14-150*(1-smoothstep(age/2))
			local top<const> = 69 + (i-1)*28
			local effect<const> = panel.rewards[i]
			local tint<const> = effect.add > 0 and theme.gold or loss
			draw:quad(left+7,top,left+128,top,left,top+21,left+121,top+21,theme.blue)
			draw:quad(left+98,top,left+132,top,left+91,top+21,left+125,top+21,tint)
			names[effect.stat]:draw(draw,left+12,top+7,theme.white)
			amounts[effect.add]:draw(draw,left+106,top+7,theme.ink)
		end
	end
	if open == 1 and panel.frame == combat_results_fade_in_frames - 1 then confirm:draw(draw,22,214,theme.cyan) end
end

return results
