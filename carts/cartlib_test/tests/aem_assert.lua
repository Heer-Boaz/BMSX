local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local events<const> = require('cartlib/event_emitter')
local apu<const>: *word = 0x08000120
local owner<const> = {id = 'aem_test'}

local ready<const> = function(t)
	t:wait_until('cartlib fixture', function() return cartlib_test_ready end, 120)
end

-- Every case ends with a silent APU that saw no late or dropped command.
local silence<const> = function(t)
	aem.stop('band')
	aem.stop('hits')
	events:remove_subscriber(owner)
	t:wait_until('silent APU', function() return apu[13] == 0 end, 10)
	assert(apu[25] == 0 and apu[26] == 0, 'AEM submitted a late or dropped APU command')
end

local count_completions<const> = function()
	local completions<const> = {count = 0}
	events:on({event = 'aem_test.done', subscriber = owner, handler = function(_, _, sender)
		completions.count = completions.count + 1
		completions.sender = sender
	end})
	return completions
end

local bits<const> = function(mask)
	local count = 0
	while mask ~= 0 do count = count + 1; mask = mask & (mask - 1) end
	return count
end

return {
	kind = 'integration',
	tests = {
		a_rest_keeps_the_playback_until_its_last_note_completes = function(t)
			ready(t)
			local completions<const> = count_completions()
			local caller<const> = {id = 'caller'}
			events:emit('aem_test.cue', caller)
			t:wait_until('first note', function() return apu[13] ~= 0 end, 10)
			t:wait_until('rest', function() return apu[13] == 0 end, 20)
			assert(aem.current('band', assets.audio_echo), 'a rest released the playback')
			assert(completions.count == 0, 'a rest completed the playback')
			t:wait_until('completion', function() return completions.count > 0 end, 60)
			assert(completions.count == 1 and completions.sender == caller, 'the completion did not reach its sender once')
			assert(aem.current('band') == nil, 'a completed playback kept its channel')
			silence(t)
		end,

		a_completion_reaches_its_sender_after_the_scene_is_gone = function(t)
			ready(t)
			local completions<const> = count_completions()
			local scene<const> = setmetatable({}, {__mode = 'v'})
			local depart<const> = function()
				local prop<const>, caller<const> = {id = 'prop'}, {id = 'caller'}
				scene.prop, scene.caller = prop, caller
				events:emit('aem_test.tone', prop)
				events:emit('aem_test.cue', caller)
			end
			depart()
			t:wait_until('emitter collected', function()
				for i = 1, 2000 do local _<const> = {i} end
				return scene.prop == nil
			end, 30)
			assert(aem.current('hits', assets.audio_held), 'a sound did not outlive its emitter')
			t:wait_until('completion', function() return completions.count > 0 end, 60)
			assert(completions.sender ~= nil and completions.sender == scene.caller and completions.sender.id == 'caller',
				'the completion lost its original sender')
			silence(t)
		end,

		identical_samples_have_independent_owners = function(t)
			ready(t)
			local a<const> = aem.play('hits', assets.audio_pair)
			local b<const> = aem.play('hits', assets.audio_pair)
			t:wait_ticks(2)
			assert(a ~= b and bits(a.mask) == 2 and bits(b.mask) == 2 and (a.mask & b.mask) == 0,
				'two plays of one stereo sample shared voices')
			assert(apu[13] == a.mask | b.mask, 'the APU does not play both samples')
			aem.stop('hits')
			assert(aem.current('hits') == nil, 'stop kept a playback')
			silence(t)
		end,

		a_stereo_onset_steals_two_voices_from_a_full_score = function(t)
			ready(t)
			local band<const> = aem.play('band', assets.audio_full)
			t:wait_until('all voices', function() return apu[13] == -1 end, 10)
			local pair<const> = aem.play('hits', assets.audio_pair)
			t:wait_ticks(2)
			assert(bits(pair.mask) == 2 and (band.mask & pair.mask) == 0 and apu[13] == -1,
				'a stereo onset did not take exactly two voices from the score')
			assert(aem.current('band', assets.audio_full) == band, 'stealing voices ended the score')
			aem.stop('band')
			t:wait_until('score stopped', function() return apu[13] == pair.mask end, 10)
			silence(t)
		end,

		a_stop_completes_nothing_and_cannot_finish_a_later_playback = function(t)
			ready(t)
			local completions<const> = count_completions()
			events:emit('aem_test.cue', owner)
			events:emit('aem_test.hold', owner)
			t:wait_until('paused', function() return apu[14] ~= 0 end, 10)
			aem.stop('band')
			assert(aem.current('band') == nil, 'stop kept the playback')
			t:wait_ticks(45)
			assert(completions.count == 0, 'a stopped playback completed')
			events:emit('aem_test.cue', owner)
			t:wait_until('completion', function() return completions.count > 0 end, 60)
			t:wait_ticks(5)
			assert(completions.count == 1, 'a stopped playback finished a later one')
			silence(t)
		end,

		pause_holds_a_score_and_resume_continues_it = function(t)
			ready(t)
			local completions<const> = count_completions()
			events:emit('aem_test.cue', owner)
			t:wait_until('first note', function() return apu[13] ~= 0 end, 10)
			events:emit('aem_test.hold', owner)
			t:wait_until('paused', function() return apu[14] ~= 0 end, 10)
			t:wait_ticks(60)
			assert(completions.count == 0 and aem.current('band', assets.audio_echo), 'a paused score advanced')
			events:emit('aem_test.continue', owner)
			t:wait_until('resumed', function() return apu[14] == 0 end, 10)
			t:wait_until('completion', function() return completions.count > 0 end, 60)
			silence(t)
		end,

		loop_sync_switches_at_the_bar_boundary = function(t)
			ready(t)
			local start<const> = apu[56]
			aem.play('band', assets.audio_cycle)
			t:wait_ticks(10)
			events:emit('aem_test.next_bar', owner)
			t:wait_until('next bar', function() return aem.current('band', assets.audio_other) ~= nil end, 60)
			assert(apu[56] - start >= 22050, 'loop sync switched before the bar ended')
			assert(aem.current('band', assets.audio_cycle) == nil, 'the outgoing score outlived its bar')
			silence(t)
		end,

		a_crossfade_replaces_only_the_outgoing_score = function(t)
			ready(t)
			aem.play('band', assets.audio_held)
			t:wait_ticks(2)
			events:emit('aem_test.replace', owner)
			assert(aem.current('band', assets.audio_other), 'a crossfade did not start the incoming score')
			t:wait_ticks(15)
			assert(aem.current('band', assets.audio_held) == nil, 'a crossfade kept the outgoing score')
			assert(aem.current('band', assets.audio_other) and apu[13] ~= 0, 'a crossfade stopped the incoming score')
			silence(t)
		end,

		an_authored_fade_keeps_the_playback = function(t)
			ready(t)
			aem.play('band', assets.audio_held, 2048)
			t:wait_ticks(2)
			events:emit('aem_test.fade_out', owner)
			t:wait_ticks(15)
			assert(aem.current('band', assets.audio_held) and apu[13] ~= 0, 'an authored fade stopped the playback')
			silence(t)
		end,
	},
}
