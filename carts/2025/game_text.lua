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

return { set_choices = set_choices, clear = clear }
