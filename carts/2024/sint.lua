local rom<const> = require('bmsx/assets')
local question_art<const> = { film = rom.image_film_addr, sport = rom.image_sport_addr }
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local fsm_library<const> = require('cartlib/fsm/library')
local prefab<const> = require('cartlib/world/prefab')
local sprite_object<const> = require('cartlib/sprite')
local quiz<const> = require('quiz')

local sint<const> = {}
local portrait<const> = {}
portrait.__index = portrait
setmetatable(portrait, { __index = sprite_object })

local portrait_def_id<const> = 'sint'
local portrait_instance_id<const> = 'sint'
local portrait_fsm_id<const> = 'sint'
local screen_width<const> = 256
local screen_height<const> = 192

function portrait:set_image(imgid)
	local visual<const> = self.sprite_component
	visual:set_imgid(imgid)
	self:set_position(screen_width - visual:source_width(), screen_height - visual:source_height())
end

local define_fsm<const> = function()
	local scoped_question_event<const> = {
		emitter = quiz.controller_instance_id,
		go = function(self, _state, question)
			self:set_image(question_art[question.imgid] or rom.image_hmm_addr)
			return '/question'
		end,
	}

	fsm_library.register(portrait_fsm_id, {
		initial = 'intro',
		listen = {
			[quiz.intro_presented_event] = {
				emitter = quiz.controller_instance_id,
				go = '/intro',
			},
			[quiz.question_presented_event] = scoped_question_event,
			[quiz.answer_presented_event] = {
				emitter = quiz.controller_instance_id,
				go = '/answer',
			},
			[quiz.completed_event] = {
				emitter = quiz.controller_instance_id,
				go = '/complete',
			},
		},
		states = {
			intro = {
				entering_state = function(self)
					self:set_image(rom.image_quiz_addr)
				end,
			},
			question = {
				listen = {
					[quiz.question_presented_event] = {
						emitter = quiz.controller_instance_id,
						go = function(self, _state, question)
							if question.imgid ~= nil then
								self:set_image(question_art[question.imgid])
							end
						end,
					},
				},
			},
			answer = {
				entering_state = function(self)
					self:set_image(rom.image_goed_addr)
				end,
			},
			complete = {
				entering_state = function(self)
					self:set_image(rom.image_klaar_addr)
				end,
			},
		},
	})
end

local register_definition<const> = function()
	prefab.define({
		def_id = portrait_def_id,
		class = portrait,
		defaults = { imgid = rom.image_quiz_addr },
		components = {
			fsm_component.factory({ portrait_fsm_id }),
		},
	})
end

sint.portrait_def_id = portrait_def_id
sint.portrait_instance_id = portrait_instance_id
sint.define_fsm = define_fsm
sint.register_definition = register_definition

return sint
