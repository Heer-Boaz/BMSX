local assets<const> = require('bmsx/assets')
local compile<const> = require('cartlib/aem/compiler')
local op<const> = require('cartlib/aem/program')
local shot<const> = assets.data_events.events['starcatch.fired'].rules[1].go.audio

return { kind = 'unit', tests = {
	linked_sound_and_modulation = function()
		local stream<const>: *rom_audio = shot
		local sample<const>: *rom_sample = stream.sample
		assert(sample.addr == assets.audio_shot_addr and sample.bytes == assets.audio_shot_len)
		local preset<const> = {
			['pitchDelta'] = 2, ['pitchRange'] = {-0.5, 0.5},
			['volumeDelta'] = -3, ['volumeRange'] = {-1, 2},
			['playbackRate'] = 1.25, ['playbackRateRange'] = {-0.25, 0.5},
			filter = { type = 'lowpass', frequency = 1000, q = 0.707, gain = 0 },
		}
		local events<const> = compile({{ channels = {sfx = {max_playbacks = 2}}, events = {
			hit = { channel = 'sfx', rules = {{ go = { audio = shot, modulation_params = preset } }} },
		} }})
		local play<const> = events.hit.action
		assert(play.kind == op.play and play.source == shot)
		assert(play.pitch_delta == 2 and play.pitch_range_min == -0.5 and play.pitch_range_span == 1)
		assert(play.volume_delta == -3 and play.volume_range_min == -1 and play.volume_range_span == 3)
		assert(play.rate == 1.25 and play.rate_range_min == -0.25 and play.rate_range_span == 0.75)
		assert(play.filter_control == 1 and play.filter_b0_b1 == 0x0097004b)
		assert(play.filter_b2_a1 == 0x8cdc004b and play.filter_a2 == 0x3452)
	end,
	merged_selectors = function()
		local defaults<const> = { channels = {sfx = {max_playbacks = 1}}, events = {
			hit = { channel = 'sfx', rules = {{ go = { stop = {} } }} },
		} }
		local custom<const> = { channels = {ui = {max_playbacks = 1}, music = {max_playbacks = 1}}, events = {
			hit = { channel = 'ui', policy = 'queue', rules = {
				{ when = { equals = { enabled = true } }, go = {
					one_of = { {audio = shot, weight = 0}, {audio = shot, weight = 3}, {audio = shot} },
					avoid_repeat = true,
				} },
			} },
			cue = { channel = 'music', rules = {
				{ when = { equals = { paused = true } }, go = { pause = {channel = 'music'} } },
			} },
		} }
		local events<const>, channels<const> = compile({ defaults, custom })
		assert(events.hit.channel == channels.ui and events.hit.queued)
		local pool<const> = events.hit.select({enabled = true})
		assert(pool.kind == op.random_weighted and #pool.actions == 2 and pool.weight_total == 4)
		assert(pool.weights[1] == 3 and pool.weights[2] == 1)
		-- The inherited stop uses the same winning policy as the prepended play.
		assert(events.hit.select(nil).channel == channels.ui)
		assert(events.cue.select({paused = true}).kind == op.pause and events.cue.select({}) == nil)
	end,
} }
