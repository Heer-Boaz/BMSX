local dialogue<const> = {}
require('globals')
local box<const> = require('dialogue_box')
local story<const> = require('story')
local input<const> = require('cartlib/input/input')
local gameplay_clock<const> = require('cartlib/clock').gameplay
local immediate_text_opts<const> = { typed = false, snap = true }
local typing<const> = { typed = true, snap = false }
local prompt_select<const> = { '(A) select' }

local show_page<const> = function(self, node)
	local page<const> = self.pages[self.page_index]
	self.text_main:set_text(page, node.typed and typing or immediate_text_opts)
	box.open(self, page.speaker or node.speaker, false)
end

local skip_typing<const> = function(self)
	if self.text_main:is_typing() then
		self.text_main:reveal_text()
		input.consume(1, gameplay_clock, 'b')
		if self.dialogue_box.choices then
			self.text_choice:set_highlighted_line(self.choice_index-1)
		end
	end
end

local update_dialogue<const> = function(self)
	local panel<const> = self.dialogue_box
	if not panel.owner.visible then return end
	if panel.closing or panel.offset > 0 then
		if box.advance(panel) then
			self.session.node_id = self.dialogue_next
			return '/run_node'
		end
	elseif self.text_main:is_typing() then
		self.text_main:type_next()
		if panel.choices and not self.text_main:is_typing() then
			panel.choices:set_highlighted_line(self.choice_index-1)
		end
	elseif not panel.choices then
		panel.arrow_tick = panel.arrow_tick % 32 + 1
	end
end

local setup_choice_menu<const> = function(self, node)
	local choice_lines<const> = {}
	for i = 1, #node.options do
		choice_lines[i] = node.options[i].label
	end
	self.choice_index = 1
	clear_texts(self.texts)
	self.text_choice:set_text(choice_lines, immediate_text_opts)
	if node.edition_menu then
		hide_combat_visuals(self.combat_visuals)
		self.text_choice:set_highlighted_line(0)
		self.text_prompt:set_text(prompt_select, immediate_text_opts)
		return
	end
	self.text_main:set_text(node.prompt, typing)
	box.open(self, node.prompt.speaker, true)
end

function dialogue.register_states(states)
	states.dialogue = {
		entering_state = function(self)
			local node<const> = story[self.session.node_id]
			hide_transition_layers(self.transition_visual)
			show_background(self.background, node.bg)
			self.text_choice:clear_text()
			self.text_prompt:clear_text()
			if node.kind == 'dialogue_inline' then
				self.pages = self.session.inline_pages
				self.dialogue_next = self.session.inline_next
			else
				self.pages = node.pages
				self.dialogue_next = node.next
				if self.session.edition == 'extended' then
					if node.extended_pages then self.pages = node.extended_pages end
					if node.extended_next then self.dialogue_next = node.extended_next end
				end
			end
			self.page_index = 1
			show_page(self, node)
		end,
		exiting_state = box.close,
		update = update_dialogue,
		input_eval = 'first',
		input_event_handlers = {
			{ pattern = 'b[jp]', go = skip_typing },
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.dialogue_box.closing or self.text_main:is_typing() then return end
					local node<const> = story[self.session.node_id]
					if self.page_index < #self.pages then
						self.page_index = self.page_index + 1
						show_page(self, node)
						return
					end
					if node.kind == 'dialogue_inline' then
						self.session.inline_pages = nil
						self.session.inline_next = nil
					end
					self.dialogue_box.closing = true
				end,
			},
		},
	}

	states.choice = {
		entering_state = function(self)
			local node<const> = story[self.session.node_id]
			hide_transition_layers(self.transition_visual)
			show_background(self.background, node.bg)
			reset_text_colors(self)
			setup_choice_menu(self, node)
		end,
		exiting_state = box.close,
		update = update_dialogue,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'up[jp]',
				go = function(self)
					if self.dialogue_box.closing then return end
					self.choice_index = math.max(1, self.choice_index - 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{
				pattern = 'down[jp]',
				go = function(self)
					if self.dialogue_box.closing then return end
					local node<const> = story[self.session.node_id]
					self.choice_index = math.min(#node.options, self.choice_index + 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{ pattern = 'b[jp]', go = skip_typing },
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.dialogue_box.closing or self.text_main:is_typing() then return end
					local node<const> = story[self.session.node_id]
					local option<const> = node.options[self.choice_index]
					if node.edition_menu then
						self.session.edition = option.edition
						self.session.node_id = node.next
						return '/run_node'
					end
					self:apply_effects(option.effects)
					self.session.inline_pages = option.result_pages
					self.session.inline_next = option.next
					self.dialogue_next = '__inline_dialogue'
					self.dialogue_box.closing = true
				end,
			},
		},
	}
end

return dialogue
