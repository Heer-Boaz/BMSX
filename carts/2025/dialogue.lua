local background<const> = require('background')
local game_text<const> = require('game_text')
local dialogue<const> = {}
local box<const> = require('dialogue_box')
local story<const> = require('story')
local input<const> = require('cartlib/input/input')
local clock<const> = require('cartlib/clock')
local immediate<const> = { typed = false, snap = true }
local typing<const> = { typed = true, snap = false }
local prompt_select<const> = { '(A) select' }

local show_page<const> = function(self, node)
	local page<const> = self.pages[self.page_index]
	self.text_main:set_text(page, node.typed and typing or immediate)
	box.layout(self, page.speaker or node.speaker, nil)
end

local enter_dialogue<const> = function(self)
	local node<const> = story[self.session.node_id]
	background.show(self.background, node.bg)
	if node.kind == 'choice' then
		game_text.set_choices(self, node.options)
		self.text_main:set_text(node.prompt, typing)
		box.layout(self, node.prompt.speaker, self.text_choice)
		return
	end
	if node.kind == 'dialogue_inline' then
		self.pages = self.session.inline_pages
		self.dialogue_next = self.session.inline_next
		self.session.inline_pages = nil
		self.session.inline_next = nil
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
end

local ready<const> = function(self)
	return story[self.session.node_id].kind == 'choice' and '/dialogue/choosing' or '/dialogue/reading'
end

local reveal<const> = function(self)
	self.text_main:reveal_text()
	input.consume(1, clock.gameplay, 'b')
end

local next_page<const> = function(self)
	if self.page_index == #self.pages then return '/dialogue/closing' end
	self.page_index = self.page_index + 1
	show_page(self, story[self.session.node_id])
	box.slide(self, 0)
	return '/dialogue/typing'
end

local choose<const> = function(self)
	local option<const> = story[self.session.node_id].options[self.choice_index]
	self:apply_effects(option.effects)
	self.session.inline_pages = option.result_pages
	self.session.inline_next = option.next
	self.dialogue_next = '__inline_dialogue'
	return '/dialogue/closing'
end

local menu_inputs<const> = function(confirm)
	return {
		{ pattern = 'up[jp]', go = function(self)
			self.choice_index = math.max(1, self.choice_index-1)
			self.text_choice:set_highlighted_line(self.choice_index-1)
		end },
		{ pattern = 'down[jp]', go = function(self)
			local options<const> = story[self.session.node_id].options
			self.choice_index = math.min(#options, self.choice_index+1)
			self.text_choice:set_highlighted_line(self.choice_index-1)
		end },
		{ pattern = 'confirm[jp]', go = confirm },
	}
end

function dialogue.register_states(states)
	states.title = {
		entering_state = function(self)
			local node<const> = story.title
			background.show(self.background, node.bg)
			game_text.set_choices(self, node.options)
			self.text_choice:set_highlighted_line(0)
			self.text_prompt:set_text(prompt_select, immediate)
		end,
		input_eval = 'first',
		exiting_state = function(self)
			self.text_choice:clear_text()
			self.text_prompt:clear_text()
		end,
		input_event_handlers = menu_inputs(function(self)
			self.session.edition = story.title.options[self.choice_index].edition
			self.session.node_id = story.title.next
			return '/run_node'
		end),
	}
	states.dialogue = {
		initial = 'opening',
		entering_state = enter_dialogue,
		exiting_state = box.close,
		states = {
			opening = {
				timelines = {
					dialogue_open = {
						def = { phase = 'presentation', frames = { 1, 0.64, 0.36, 0.16, 0.04, 0 }, apply = box.slide },
						on_finished = '/dialogue/typing',
					},
				},
				input_event_handlers = {
					{ pattern = 'b[jp]', go = function(self)
						self.timelines:seek_to_end('dialogue_open')
						reveal(self)
						return ready(self)
					end },
				},
			},
			typing = {
				update = function(self)
					if self.text_main:is_typing() then self.text_main:type_next() end
					if not self.text_main:is_typing() then return ready(self) end
				end,
				input_event_handlers = { { pattern = 'b[jp]', go = reveal } },
			},
			reading = {
				timelines = {
					dialogue_arrow = { def = {
						phase = 'presentation',
						frames = { 0,1,2,3,3,2,1,0 },
						frame_duration = 4*clock.gameplay_delta_milliseconds(),
						playback_mode = 'loop',
						apply = function(self, y) self.dialogue_box.arrow_y = y end,
					} },
				},
				exiting_state = function(self) self.dialogue_box.arrow_y = nil end,
				input_event_handlers = { { pattern = 'confirm[jp]', go = next_page } },
			},
			choosing = {
				entering_state = function(self)
					self.text_choice:set_highlighted_line(self.choice_index-1)
				end,
				input_eval = 'first',
				input_event_handlers = menu_inputs(choose),
			},
			closing = {
				timelines = {
					dialogue_close = {
						def = { phase = 'presentation', frames = { 0, 0.04, 0.16, 0.36, 0.64, 1 }, apply = box.slide },
						on_finished = function(self)
							self.session.node_id = self.dialogue_next
							return '/run_node'
						end,
					},
				},
			},
		},
	}
end

return dialogue
