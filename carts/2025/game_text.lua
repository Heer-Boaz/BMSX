-- Measure the complete page, not the prefix currently revealed by the typewriter.
local height<const> = function(text)
	local offsets<const> = text.wrapped_line_y_offsets
	return offsets[#offsets] + text.text_component.font.line_height
end

local instant_choice_text<const> = { typed = false, snap = true }
local set_choices<const> = function(self, options)
	local lines<const> = self.choice_lines
	for i = 1, #options do lines[i] = options[i].label end
	for i = #lines, #options+1, -1 do lines[i] = nil end
	self.choice_index = 1
	self.text_choice:set_text(lines, instant_choice_text)
end

local clear<const> = function(owner)
	owner.text_main:clear_text()
	owner.text_choice:clear_text()
	owner.text_prompt:clear_text()
end

local menu_inputs<const> = function(confirm)
	return {
		{ pattern = 'up[jp]', go = function(self)
			self.choice_index = math.max(1, self.choice_index-1)
			self.text_choice:set_highlighted_line(self.choice_index-1)
		end },
		{ pattern = 'down[jp]', go = function(self)
			self.choice_index = math.min(#self.choice_lines, self.choice_index+1)
			self.text_choice:set_highlighted_line(self.choice_index-1)
		end },
		{ pattern = 'confirm[jp]', go = confirm },
	}
end

-- The next input sample is latched before the first highlighted frame is
-- presented. Only the following samples can be responses to that frame.
local choice_state<const> = function(confirm, show_prompt)
	return {
		entering_state = function(self)
			if show_prompt then self.text_prompt.visible = true end
			self.text_choice:set_highlighted_line(self.choice_index - 1)
		end,
		initial = 'presenting',
		states = {
			presenting = { update = function() return '../active' end },
			active = {
				input_eval = 'first',
				input_event_handlers = menu_inputs(confirm),
			},
		},
	}
end

return { height = height, set_choices = set_choices, clear = clear, menu_inputs = menu_inputs, choice_state = choice_state }
