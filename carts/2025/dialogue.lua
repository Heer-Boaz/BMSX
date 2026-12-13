local dialogue<const> = {}
require('globals')
local box<const> = require('dialogue_box')
local story<const> = require('story')
local stagger<const> = require('stagger')
local input<const> = require('cartlib/input/input')
local gameplay_clock<const> = require('cartlib/clock').gameplay
local immediate_text_opts<const> = { typed = false, snap = true }

local prompt_skip<const> = { '(B) skip' }
local prompt_next<const> = { '(A) Next' }
local prompt_continue<const> = { '(A) Continue' }
local prompt_select<const> = { '(A) select' }

local dialogue_completion_prompt<const> = function(director)
	return director.page_index < #director.pages and prompt_next or prompt_continue
end

function dialogue.register_methods(director)

	function director:show_dialogue_page(typed, prompt_lines)
		local page<const> = self.pages[self.page_index]
		self.text_choice:clear_text()
		self.text_prompt:clear_text()
		stagger.play(self, 'calm', {
			bg = self.background,
			bg_dim = false,
			text_main = self.text_main,
			text_choice = self.text_choice,
			text_prompt = self.text_prompt,
			text_lines = page,
			text_typed = typed,
			text_prompt_lines = prompt_lines,
		})
		box.open(self, page.speaker or story[self.session.node_id].speaker, false)
	end

	function director:skip_typing()
		if self.text_main:is_typing() then
			self.text_main:reveal_text()
			input.consume(1, gameplay_clock, 'b')
			return true
		end
		return false
	end

	function director:setup_choice_menu(node)
		local choice_lines<const> = {}
		for i = 1, #node.options do
			choice_lines[i] = node.options[i].label
		end
		self.choice_index = 1
		if node.edition_menu then
			hide_combat_visuals(self.combat_visuals)
			clear_texts(self.texts)
			self.text_choice:set_text(choice_lines, immediate_text_opts)
			self.text_choice:set_highlighted_line(0)
			self.text_prompt:set_text(prompt_select, immediate_text_opts)
			return
		end
		self.text_prompt:clear_text()
		stagger.play(self, 'calm', {
			bg = self.background,
			bg_dim = false,
			text_main = self.text_main,
			text_choice = self.text_choice,
			text_prompt = self.text_prompt,
			text_lines = node.prompt,
			text_choice_lines = choice_lines,
			text_typed = true,
		})
		box.open(self, node.prompt.speaker or 'choice', true)
	end
end

function dialogue.register_states(states)

	states.dialogue = {
		entering_state = function(self)
			local node<const> = story[self.session.node_id]
			hide_transition_layers(self.transition_visual)
			show_background(self.background, node.bg)
			reset_text_colors(self)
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
			local prompt_lines<const> = node.typed and prompt_skip or dialogue_completion_prompt(self)
			self:show_dialogue_page(node.typed, prompt_lines)
		end,
		exiting_state = box.close,
		update = function(self)
			if self.stagger_blocked then
				return
			end

			local main<const> = self.text_main
			if main:is_typing() then
				main:type_next()
				if not main:is_typing() then
					self.text_prompt:set_text(dialogue_completion_prompt(self), immediate_text_opts)
				end
			end
		end,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'b[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					if self:skip_typing() then
						self.text_prompt:set_text(dialogue_completion_prompt(self), immediate_text_opts)
					end
				end
			},
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					if self.text_main:is_typing() then return end

					if self.page_index < #self.pages then
						self.page_index = self.page_index + 1
						local node<const> = story[self.session.node_id]
						local prompt_lines<const> = node.typed and prompt_skip or dialogue_completion_prompt(self)
						self:show_dialogue_page(node.typed, prompt_lines)
						return
					end
					local node<const> = story[self.session.node_id]
					if node.kind == 'dialogue_inline' then
						self.session.inline_pages = nil
						self.session.inline_next = nil
					end
					self.session.node_id = self.dialogue_next
					return '/run_node'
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
			self:setup_choice_menu(node)
		end,
		exiting_state = box.close,
		update = function(self)
			if self.stagger_blocked then
				return
			end
			local main<const> = self.text_main
			local choice_text<const> = self.text_choice
			if main:is_typing() then
				main:type_next()
				if not main:is_typing() then
					self.text_prompt:set_text(prompt_select, immediate_text_opts)
					choice_text:set_highlighted_line(self.choice_index - 1)
				end
			end
		end,
		input_eval = 'first',
		input_event_handlers = {
			{
				pattern = 'up[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					self.choice_index = math.max(1, self.choice_index - 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{
				pattern = 'down[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					local node<const> = story[self.session.node_id]
					self.choice_index = math.min(#node.options, self.choice_index + 1)
					if not self.text_main:is_typing() then
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end,
			},
			{
				pattern = 'b[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					if self:skip_typing() then
						self.text_prompt:set_text(prompt_select, immediate_text_opts)
						self.text_choice:set_highlighted_line(self.choice_index - 1)
					end
				end
			},
			{
				pattern = 'confirm[jp]',
				go = function(self)
					if self.stagger_blocked then return end
					if self.text_main:is_typing() then return end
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
					self.session.node_id = '__inline_dialogue'
					return '/run_node'
				end,
			},
		},
	}
end

return dialogue
