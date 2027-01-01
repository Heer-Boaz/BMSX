local timeline_module<const> = require('cartlib/timeline/timeline')
local timeline_clock_source<const> = require('cartlib/timeline/clock_source')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local world_object<const> = require('cartlib/world/world_object')

return {
	kind = 'unit',
	tests = {
		playback_ownership = function()
			local library<const> = require('cartlib/fsm/library')
			local component<const> = require('cartlib/fsm/fsm_component')
			local world<const> = require('cartlib/world/world')
			local prefab<const> = require('cartlib/world/prefab')
			require('cartlib/gx/display').reset_320x240()
			world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
				frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
			local walk<const> = { frames = { 1, 2 } }
			local publish<const> = function(target, frame, increment) target.pose = frame + increment end
			local fall<const> = { frames = { 3 }, apply = publish, params = 0 }
			local rise<const> = { frames = { 4, 5 }, apply = publish, params = 0 }
			local shifted<const> = { params = 10 }
			library.register('motion', {
				initial = 'walking',
				states = {
					walking = {
						on = { leave = '/idle' },
						timelines = { body = { def = walk, on_finished = '/unexpected' } },
					},
					idle = {}, unexpected = {},
				},
			})
			library.register('reaction', {
				initial = 'idle',
				states = {
					idle = { on = { hit = '/fall' } },
					fall = { timelines = { body = {
						def = fall, target_path = { 'sprite' },
						play_options = function() return shifted end, on_finished = '/rise',
					} } },
					rise = { timelines = { body = { def = rise, on_finished = '/idle' } } },
				},
			})
			prefab.define({ def_id = 'runner', components = {
				timeline_component.new, component.factory({ 'motion', 'reaction' }),
			} })
			local actor<const> = world.spawn('runner', { sprite = {} })
			world.start()
			local body<const> = actor.timelines:get('body')
			assert(body:value() == 1)
			actor.state_machines:dispatch('hit')
			assert(actor.sprite.pose == 13 and actor.pose == nil)
			assert(body:value() == 3 and actor.state_machines:get_machine('motion').current_id == 'walking')
			actor.state_machines:dispatch('leave')
			assert(body.playing and actor.state_machines:get_machine('motion').current_id == 'idle')
			actor.timelines:advance('body')
			assert(body.playing and actor.pose == 4 and actor.sprite.pose == 13)
			actor.timelines:play('body', { def = walk })
			actor.timelines:advance('body')
			actor.timelines:advance('body')
			assert(not body.playing and actor.state_machines:get_machine('reaction').current_id == 'rise')
			world.clear()
		end,
		nested_program_switch = function()
			local owner<const> = setmetatable({ id = 'nested' }, world_object)
			world_object._initialize(owner)
			local timelines<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			local leaf<const> = {
				duration_ms = 80, tracks = {
					{ kind = 'tag', name = 'busy', tag = 'busy', start = { time_ms = 0 }, ['end'] = { time_ms = 70 } },
					{ kind = 'value', path = { 'pose' }, interpolation = 'linear',
						keys = { { time_ms = 0, value = 0 }, { time_ms = 80, value = 80 } } },
				},
			}
			local inner<const> = { subsequences = {
				{ start_time_ms = 0, duration_ms = 80, sequence = leaf },
			} }
			local outer<const> = { subsequences = {
				{ start_time_ms = 0, duration_ms = 80, sequence = inner },
				{ start_time_ms = 0, duration_ms = 80, sequence = leaf },
			} }
			local flat<const> = { frames = { 7, 8 }, frame_duration = 20 }
			timelines:register('body', flat)
			timelines:register('body', outer)
			timelines:register('body', inner)
			for i = 1, 3 do
				timelines:play('body', { def = outer })
				timelines:tick_gameplay(20)
				assert(owner.pose == 20 and owner:has_tag('busy'))
				timelines:play('body', { def = inner })
				timelines:tick_gameplay(40)
				assert(owner.pose == 40 and owner:has_tag('busy'))
				local body<const> = timelines:play('body')
				assert(body:value() == 7 and not owner:has_tag('busy'))
			end
		end,
		shared_state_playback = function()
			local library<const> = require('cartlib/fsm/library')
			local component<const> = require('cartlib/fsm/fsm_component')
			local world<const> = require('cartlib/world/world')
			local prefab<const> = require('cartlib/world/prefab')
			require('cartlib/gx/display').reset_320x240()
			world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
				frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
			library.register('shared', {
				initial = 'playing',
				states = {
					playing = { timelines = { pose = {
						def = { frames = { { frame = 7 }, { frame = 8 } }, apply = true, clock_source = timeline_clock_source.manual },
						target_path = { 'sprite' },
						on_finished = '/done',
					} } },
					done = {},
				},
			})
			prefab.define({ def_id = 'actor', components = { timeline_component.new, component.factory({ 'shared' }) } })
			local a<const> = world.spawn('actor', { sprite = { frame = 0 } })
			local b<const> = world.spawn('actor', { sprite = { frame = 0 } })
			world.start()
			a.timelines:get('pose'):set_frame_count(1)
			library.register('shared', { initial = 'new', states = { new = {} } })
			local c<const> = world.spawn('actor', {})
			assert(c.state_machines:get_machine('shared').current_id == 'new')
			a.timelines:advance('pose')
			assert(a.state_machines:get_machine('shared').current_id == 'done' and a.sprite.frame == 7)
			assert(b.state_machines:get_machine('shared').current_id == 'playing' and b.sprite.frame == 7)
			b.timelines:advance('pose')
			assert(b.sprite.frame == 8 and a.sprite.frame == 7)
			b.timelines:advance('pose')
			assert(b.state_machines:get_machine('shared').current_id == 'done')
			world.clear()
		end,
		manual_prefix_playback = function()
			local owner<const> = setmetatable({ id = 'manual' }, world_object)
			world_object._initialize(owner)
			local timelines<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			local wait<const> = { frames = timeline_module.range(4), clock_source = timeline_clock_source.manual }
			timelines:register('short', wait)
			timelines:register('full', wait)
			local short<const> = timelines:play('short')
			short:set_frame_count(2)
			local full<const> = timelines:play('full')
			timelines:advance('short')
			timelines:advance('full')
			assert(short.playing and short:value() == 1)
			timelines:advance('short')
			timelines:advance('full')
			assert(not short.playing and short.ended and full.playing and full:value() == 2)
			timelines:stop('full')
			timelines:play('full', { rewind = false, snap_to_start = false })
			timelines:play('short')
			timelines:advance('full')
			timelines:advance('short')
			timelines:advance('short')
			assert(full:value() == 3 and short.playing and short:value() == 2)
		end,
		a_frame_sequence_repeats_a_part = function()
			local frames<const> = timeline_module.build_frame_sequence({
				{ value = 'a', hold = 2 },
				{ repetitions = 2, sequence = { { value = 'b' }, { value = 'c', hold = 2 } } },
				{ value = 'a' },
			})
			assert(table.concat(frames) == 'aabccbcca')
		end,
		a_frame_sequence_shows_a_series_of_images = function()
			local rom<const> = require('data')
			local names<const> = { [rom.image_step_1] = '1', [rom.image_step_2] = '2', [rom.image_step_3] = '3' }
			local shown<const> = function(entry)
				local frames<const> = timeline_module.build_frame_sequence({ entry })
				for i = 1, #frames do frames[i] = names[frames[i]] end
				return table.concat(frames)
			end
			assert(shown({ images = rom.images_step }) == '123')
			assert(shown({ images = rom.images_step, first = 3, last = 2, hold = 2 }) == '3322')
			assert(shown({ images = rom.images_step, step = 2, hold = 2 }) == '1133')
			assert(shown({ images = rom.images_step, first = 3, last = 1, step = 2 }) == '31')
			assert(shown({ images = rom.images_step, hold = 1.5 }) == '1223')
			assert(shown({ images = rom.images_step, hold = 0.5 }) == '2')
		end,
		playback_begins_at_its_start_frame = function()
			local owner<const> = setmetatable({ id = 'later' }, world_object)
			world_object._initialize(owner)
			local timelines<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			timelines:register('run', {
				frames = { 'a', 'b', 'c', 'd' }, playback_mode = 'loop', clock_source = timeline_clock_source.manual,
			})
			local run<const> = timelines:play('run', { start_frame = 2 })
			assert(run:value() == 'c')
			timelines:advance('run')
			timelines:advance('run')
			assert(run:value() == 'a')
		end,
		apply_gets_every_frame_once = function()
			local library<const> = require('cartlib/fsm/library')
			local component<const> = require('cartlib/fsm/fsm_component')
			local input_group<const> = require('cartlib/world/tick_group').input
			local gameplay<const> = require('cartlib/clock').gameplay
			local timeline_system<const> = require('cartlib/timeline/timeline_system')
			local world<const> = require('cartlib/world/world')
			local prefab<const> = require('cartlib/world/prefab')
			require('cartlib/gx/display').reset_320x240()
			local jumper
			world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
				frame_interval_vblanks = 1, spaces = { 'stage' }, ticks = {
					{ group = input_group, clock_source = gameplay, update = function()
						if jumper.wants_jump then
							jumper.wants_jump = false
							jumper.state_machines:dispatch('jump')
						end
					end },
					timeline_system.physical_gameplay_tick,
				} })
			library.register('jumper', {
				initial = 'standing',
				states = {
					standing = { on = { jump = '/jumping' } },
					jumping = { timelines = { jump = {
						def = { phase = 'physical', frames = { 1, 10, 100 }, playback_mode = 'once',
							apply = function(self, step) self.moved = self.moved + step end },
						on_finished = '/standing',
					} } },
				},
			})
			prefab.define({ def_id = 'jumper', components = { timeline_component.new, component.factory({ 'jumper' }) } })
			jumper = world.spawn('jumper', { moved = 0 })
			world.start()
			local expect<const> = function(moved, state)
				assert(jumper.moved == moved, 'moved ' .. jumper.moved)
				assert(jumper.state_machines:get_machine('jumper').current_id == state)
			end
			-- Between updates: the first frame at once, then one per update.
			jumper.state_machines:dispatch('jump')
			expect(1, 'jumping')
			world.update()
			expect(11, 'jumping')
			world.update()
			expect(111, 'jumping')
			world.update()
			expect(111, 'standing')
			-- From an earlier tick group: the first two frames share the update.
			jumper.moved, jumper.wants_jump = 0, true
			world.update()
			expect(11, 'jumping')
			world.update()
			expect(111, 'jumping')
			world.update()
			expect(111, 'standing')
			world.clear()
		end,
		a_pingpong_turn_applies_no_frame_again = function()
			local owner<const> = setmetatable({ id = 'pingpong', applied = '' }, world_object)
			world_object._initialize(owner)
			local timelines<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			timelines:register('swing', { frames = { 1, 2, 3 }, playback_mode = 'pingpong',
				apply = function(self, frame) self.applied = self.applied .. frame end })
			timelines:play('swing')
			-- Each turn holds its end frame for one more advance.
			for _ = 1, 11 do timelines:advance('swing') end
			assert(owner.applied == '123212321', owner.applied)
		end,
		frame_and_step_outputs = function()
			local apply<const> = require('cartlib/timeline/apply')
			local frame<const> = { nested = { [300] = 7 } }
			local track_paths<const> = { { binding_index = 1, path = { 'count' } } }
			local appliers<const>, paths<const>
				= apply.compile_frames({ frame, { nested = { [300] = 8 } } }, track_paths)
			assert(#paths == 2 and paths[1] == track_paths[1] and #track_paths == 1)
			assert(paths[2].path[1] == 'nested' and paths[2].path[2] == 300)
			local out<const> = {}
			local entry<const> = {
				output_receivers = { {}, out },
				primary_binding = out,
				bindings = { out, {} },
				channel_writers = { function(binding, value) binding.count = value end },
			}
			appliers[2](entry, { nested = { [300] = 42 } })
			assert(out[300] == 42)
			apply.compile_step_apply({ 'visible' }, nil, 1, nil, 2)(entry, false)
			apply.compile_step_apply({}, nil, 1, 1)(entry, 10)
			apply.compile_step_apply({}, nil, 2, 1)(entry, 20)
			assert(out.visible == false and out.count == 10 and entry.bindings[2].count == 20)

			-- Switching programs must not resolve the old paths against a new target.
			local owner<const> = setmetatable({ id = 'poses' }, world_object)
			world_object._initialize(owner)
			local clips<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			local sprite<const> = { frames = { { sprite = { frame = 2 } } }, apply = true }
			local label<const> = { frames = { { label = { value = 3 } } }, apply = true }
			local pose<const> = clips:register('pose', sprite)
			clips:register('pose', label)
			local a<const>, b<const> = { sprite = {} }, { label = {} }
			clips:play('pose', { target = a })
			assert(clips:play('pose', { target = b, def = label }) == pose)
			assert(a.sprite.frame == 2 and b.label.value == 3)
		end,
		linear_value = function()

			local owner<const> = setmetatable({ id = 'timeline_linear_value_test' }, world_object)
			world_object._initialize(owner)

			local timelines<const> = timeline_component.new(owner,{clock_mode='manual'})
			timelines:on_attach()
			local target<const> = { value = -1, method = -1 }
			timelines:register('time_linear', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				tracks = {
					{
						kind = 'value',
						interpolation = 'linear',
						apply = function(binding, value, _params, evaluation)
							binding.value = value
							binding.method = evaluation.method
						end,
						keys = {
							{ time_ms = 100, value = 0 },
							{ time_ms = 0, value = 0 },
							{ time_ms = 50, value = 20 },
						},
					},
				},
			})
			timelines:play('time_linear', { target = target })
			assert(target.value == 0 and target.method == timeline_module.update_method.play)
			timelines:tick_gameplay(25)
			assert(target.value == 10)
			timelines:tick_gameplay(25)
			assert(target.value == 20)
			timelines:seek_time('time_linear', 75)
			assert(target.value == 10 and target.method == timeline_module.update_method.jump)
			timelines:scrub_time('time_linear', 100)
			assert(target.value == 0 and target.method == timeline_module.update_method.scrub)
			timelines:seek_time('time_linear', 25)
			assert(target.value == 10 and target.method == timeline_module.update_method.jump)
			timelines:stop('time_linear')

			local frame_target<const> = { nested = { value = -1, other = -1, constant = -1 } }
			timelines:register('frame_linear', {
				target = frame_target,
				frames = timeline_module.range(5),
				frame_duration = 20,
				tracks = {
					{
						kind = 'value',
						interpolation = 'linear',
						path = { 'nested', 'value' },
						keys = {
							{ frame = 0, value = 0 },
							{ frame = 4, value = 40 },
						},
					},
					{
						kind = 'value',
						interpolation = 'linear',
						path = { 'nested', 'other' },
						keys = {
							{ frame = 0, value = 5 },
							{ frame = 4, value = 9 },
						},
					},
					{
						kind = 'value',
						interpolation = 'linear',
						path = { 'nested', 'constant' },
						keys = {
							{ frame = 2, value = 7 },
						},
					},
				},
			})
			timelines:play('frame_linear', { target = frame_target })
			assert(frame_target.nested.value == 0 and frame_target.nested.other == 5)
			assert(frame_target.nested.constant == 7)
			timelines:tick_gameplay(20)
			assert(frame_target.nested.value == 10 and frame_target.nested.other == 6)
			timelines:seek('frame_linear', 3)
			assert(frame_target.nested.value == 30 and frame_target.nested.other == 8)
			timelines:stop('frame_linear')

			local built_target<const> = { value = -1 }
			local short<const> = {
				target = built_target,
				frames = timeline_module.range(5),
				frame_duration = 20,
				tracks = {
					{
						kind = 'value',
						interpolation = 'linear',
						path = { 'value' },
						keys = {
							{ u = 0, value = 0 },
							{ u = 0.5, value = 80 },
							{ u = 1, value = 0 },
						},
					},
				},
			}
			local long<const> = {
				target = built_target, frames = timeline_module.range(9),
				frame_duration = 20, tracks = short.tracks,
			}
			timelines:register('frame_lengths', short)
			timelines:register('frame_lengths', long)
			timelines:play('frame_lengths')
			timelines:tick_gameplay(20)
			assert(built_target.value == 40)
			timelines:tick_gameplay(20)
			assert(built_target.value == 80)
			timelines:play('frame_lengths', { def = long })
			timelines:tick_gameplay(20)
			assert(built_target.value == 20)
			timelines:tick_gameplay(20)
			assert(built_target.value == 40)
			timelines:stop('frame_lengths')

			local pingpong_target<const> = { value = -1 }
			timelines:register('pingpong_linear', {
				target = pingpong_target,
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'pingpong',
				tracks = {
					{
						kind = 'value',
						interpolation = 'linear',
						path = { 'value' },
						keys = {
							{ time_ms = 0, value = 0 },
							{ time_ms = 100, value = 100 },
						},
					},
				},
			})
			timelines:play('pingpong_linear', { target = pingpong_target })
			timelines:tick_gameplay(125)
			assert(pingpong_target.value == 75)
			timelines:tick_gameplay(50)
			assert(pingpong_target.value == 25)
			timelines:stop('pingpong_linear')

			local child<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				bindings = { 'camera' },
				tracks = {
					{
						kind = 'value',
						interpolation = 'linear',
						binding = 'camera',
						path = { 'value' },
						keys = {
							{ time_ms = 0, value = 0 },
							{ time_ms = 100, value = 100 },
						},
					},
				},
			}
			local camera<const> = { value = -1 }
			timelines:define('nested_linear', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						playback_mode = 'loop',
						sequence = child,
					},
				},
			}, { camera = camera })
			timelines:play('nested_linear', { bindings = { camera = camera } })
			timelines:tick_gameplay(225)
			assert(camera.value == 25)
			timelines:seek_time('nested_linear', 125)
			assert(camera.value == 25)
			timelines:stop('nested_linear')

			timelines:register('manual_schedule', {
				frames = timeline_module.range(5),
				frame_duration = 20,
				clock_source = timeline_clock_source.manual,
			})
			timelines:play('manual_schedule')
			local manual_schedule<const> = timelines:get('manual_schedule')
			timelines:tick_gameplay(20)
			assert(manual_schedule:value() == 0)
			timelines:advance('manual_schedule')
			assert(manual_schedule:value() == 1)
			local other<const> = { frames = timeline_module.range(3), frame_duration = 20 }
			assert(timelines:register('manual_schedule', other) == manual_schedule)
			assert(manual_schedule.playing and manual_schedule:value() == 1)
			timelines:play('manual_schedule', { def = other })
			local scheduled<const> = timelines:register('scheduled', other)
			local independent<const> = timeline_component.new(owner, {
				clock_mode = 'manual', timelines = { fixed = { clock_source = timeline_clock_source.manual } },
			})
			independent:register('fixed', other)
			local fixed<const> = independent:play('fixed')
			independent:tick_gameplay(20)
			assert(fixed:value() == 0)
			timelines:play('scheduled')
			timelines:tick_gameplay(20)
			assert(manual_schedule:value() == 0 and scheduled:value() == 1)
			timelines:stop('manual_schedule')
			timelines:stop('scheduled')

			timelines:register('platform_schedule', {
				frames = timeline_module.range(1),
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				clock_source = timeline_clock_source.platform,
			})
			timelines:register('frame_schedule', {
				frames = timeline_module.range(1),
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				clock_source = timeline_clock_source.frame,
			})
			timelines:play('platform_schedule')
			timelines:play('frame_schedule')
			timelines:tick_frame(20)
			assert(timelines:get('platform_schedule').position_ms == 0)
			assert(timelines:get('frame_schedule').position_ms == 20)
			timelines:tick_platform(20)
			assert(timelines:get('platform_schedule').position_ms == 20)
			timelines:stop('platform_schedule')
			timelines:stop('frame_schedule')

			timelines:register('audio_schedule', {
				frames = timeline_module.range(1),
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				clock_source = timeline_clock_source.audio,
			})
			timelines:play('audio_schedule')
			timelines:tick_audio(25)
			assert(timelines:get('audio_schedule').position_ms == 25)
			timelines:stop('audio_schedule')

			timelines:register('immediate_schedule', {
				frames = timeline_module.range(3),
				frame_duration = 0,
				auto_tick = true,
			})
			timelines:play('immediate_schedule')
			timelines:tick_gameplay(20)
			assert(timelines:get('immediate_schedule'):value() == 1)
			timelines:stop('immediate_schedule')
		end,
		cubic_value = function()

			local abs<const> = math.abs

			local assert_close<const> = function(actual, expected)
				assert(abs(actual - expected) < 0.000001)
			end

			local owner<const> = setmetatable({ id = 'timeline_cubic_value_test' }, world_object)
			world_object._initialize(owner)

			local timelines<const> = timeline_component.new(owner,{clock_mode='manual'})
			timelines:on_attach()
			local target<const> = { value = -1, method = -1 }
			timelines:register('time_cubic', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				tracks = {
					{
						kind = 'value',
						interpolation = 'cubic',
						apply = function(binding, value, _params, evaluation)
							binding.value = value
							binding.method = evaluation.method
						end,
						keys = {
							{ time_ms = 100, value = 10, arrive_tangent = 0 },
							{ time_ms = 0, value = 0, leave_tangent = 0.2 },
						},
					},
				},
			})
			timelines:play('time_cubic', { target = target })
			assert_close(target.value, 0)
			timelines:tick_gameplay(25)
			assert_close(target.value, 4.375)
			timelines:tick_gameplay(25)
			assert_close(target.value, 7.5)
			timelines:seek_time('time_cubic', 75)
			assert_close(target.value, 9.375)
			assert(target.method == timeline_module.update_method.jump)
			timelines:scrub_time('time_cubic', 100)
			assert_close(target.value, 10)
			assert(target.method == timeline_module.update_method.scrub)
			timelines:stop('time_cubic')

			local frame_target<const> = { nested = { value = -1 } }
			timelines:register('frame_cubic', {
				target = frame_target,
				frames = timeline_module.range(5),
				frame_duration = 20,
				tracks = {
					{
						kind = 'value',
						interpolation = 'cubic',
						path = { 'nested', 'value' },
						keys = {
							{ frame = 0, value = 0, leave_tangent = 0 },
							{ frame = 2, value = 20, arrive_tangent = 0, leave_tangent = 0 },
							{ frame = 4, value = 40, arrive_tangent = 0 },
						},
					},
				},
			})
			timelines:play('frame_cubic', { target = frame_target })
			assert_close(frame_target.nested.value, 0)
			timelines:tick_gameplay(20)
			assert_close(frame_target.nested.value, 10)
			timelines:seek('frame_cubic', 3)
			assert_close(frame_target.nested.value, 30)
			timelines:seek('frame_cubic', 1)
			assert_close(frame_target.nested.value, 10)
			timelines:stop('frame_cubic')

			local pingpong_target<const> = { value = -1 }
			timelines:register('pingpong_cubic', {
				target = pingpong_target,
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'pingpong',
				tracks = {
					{
						kind = 'value',
						interpolation = 'cubic',
						path = { 'value' },
						keys = {
							{ time_ms = 0, value = 0, leave_tangent = 0 },
							{ time_ms = 100, value = 100, arrive_tangent = 0 },
						},
					},
				},
			})
			timelines:play('pingpong_cubic', { target = pingpong_target })
			timelines:tick_gameplay(125)
			assert_close(pingpong_target.value, 84.375)
			timelines:tick_gameplay(50)
			assert_close(pingpong_target.value, 15.625)
			timelines:stop('pingpong_cubic')

			local child<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				bindings = { 'camera' },
				tracks = {
					{
						kind = 'value',
						interpolation = 'cubic',
						binding = 'camera',
						path = { 'value' },
						keys = {
							{ time_ms = 0, value = 0, leave_tangent = 0 },
							{ time_ms = 100, value = 100, arrive_tangent = 0 },
						},
					},
				},
			}
			local camera<const> = { value = -1 }
			timelines:define('nested_cubic', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						playback_mode = 'loop',
						sequence = child,
					},
				},
			}, { camera = camera })
			timelines:play('nested_cubic', { bindings = { camera = camera } })
			timelines:tick_gameplay(225)
			assert_close(camera.value, 15.625)
			timelines:seek_time('nested_cubic', 175)
			assert_close(camera.value, 84.375)
			timelines:stop('nested_cubic')
		end,
		from_the_current_value = function()
			local ease_out_quad<const> = require('cartlib/easing').ease_out_quad
			local world<const> = require('cartlib/world/world')
			local prefab<const> = require('cartlib/world/prefab')
			local owner<const> = setmetatable({ id = 'timeline_current_value_test' }, world_object)
			world_object._initialize(owner)
			local timelines<const> = timeline_component.new(owner, { clock_mode = 'manual' })
			timelines:on_attach()
			local close<const> = function(actual, expected)
				assert(math.abs(actual - expected) < 0.001, 'expected ' .. expected .. ', got ' .. actual)
			end

			-- The value it found is the one of the frame before the first.
			local target<const> = { push = 4, side = 10 }
			timelines:register('frames', {
				target = target,
				frames = timeline_module.range(8),
				frame_duration = 20,
				tracks = {
					{ kind = 'value', interpolation = 'linear', from = 'current', path = { 'push' }, keys = {
						{ frame = 3, value = 20, ease = ease_out_quad },
						{ frame = 5, value = 0 },
						{ frame = 7, value = 8, ease = ease_out_quad },
					} },
					{ kind = 'value', interpolation = 'linear', from = 'current', path = { 'side' }, keys = { { frame = 4, value = 0 } } },
				},
			})
			local expect<const> = function(...)
				local pushes<const> = { ... }
				timelines:play('frames')
				for frame = 1, #pushes do
					close(target.push, pushes[frame])
					timelines:tick_gameplay(20)
				end
			end
			expect(11, 16, 19, 20, 10, 0, 6, 8)
			close(target.side, 0)
			-- Another playback starts at what is there by then.
			target.side = -5
			expect(13.25, 17, 19.25, 20, 10)
			close(target.side, 0)
			-- Started halfway another one; going back uses the value of this playback.
			target.push = 12
			expect(15.5, 18)
			timelines:seek('frames', 6)
			close(target.push, 6)
			timelines:seek('frames', 0)
			close(target.push, 15.5)
			timelines:stop('frames')

			local clip<const> = {
				continuous = true, phase = 'presentation', duration_ms = 100,
				tracks = { { kind = 'value', interpolation = 'cubic', from = 'current', path = { 'push' }, keys = {
					{ time_ms = 50, value = 10, leave_tangent = 0 },
					{ time_ms = 100, value = 20, arrive_tangent = 0 },
				} } },
			}
			timelines:register('clips', {
				target = target, continuous = true, phase = 'presentation', duration_ms = 300,
				subsequences = { { id = 'later', start_time_ms = 100, duration_ms = 100, sequence = clip } },
			})
			timelines:play('clips')
			target.push = 2
			timelines:tick_gameplay(100)
			close(target.push, 2)
			timelines:tick_gameplay(25)
			close(target.push, 6)
			timelines:tick_gameplay(50)
			close(target.push, 15)
			timelines:stop('clips')

			require('cartlib/gx/display').reset_320x240()
			world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1,
				frame_interval_vblanks = 1, ticks = {}, spaces = { 'stage' } })
			prefab.define({ def_id = 'cartlib_test.platform', class = require('cartlib/world/object_2d') })
			local platform<const> = world.spawn('cartlib_test.platform', { x = 40, y = 8 })
			timelines:register('place', {
				target = platform, phase = 'physical', continuous = true, duration_ms = 100,
				tracks = { { kind = 'spatial', operation = 'position2', channels = {
					x = { interpolation = 'linear', from = 'current', keys = { { time_ms = 100, value = 60, ease = ease_out_quad } } },
					y = { interpolation = 'step', from = 'current', keys = { { time_ms = 50, value = 30 } } },
				} } },
			}, nil, { phase = 'physical' })
			timelines:play('place')
			timelines:tick_gameplay(25)
			close(platform.ox, 48.75)
			close(platform.oy, 8)
			timelines:tick_gameplay(75)
			close(platform.ox, 60)
			close(platform.oy, 30)
		end,
		subsequence = function()

			local owner<const> = setmetatable({ id = 'timeline_subsequence_test', value = 0 }, world_object)
			world_object._initialize(owner)

			local event_count = 0
			local backward_count = 0
			owner:on({
				event = 'child.zero',
				handler = function()
					event_count = event_count + 1
				end,
			})
			owner:on({
				event = 'child.backward',
				handler = function()
					backward_count = backward_count + 1
				end,
			})

			local camera<const> = { value = 0 }
			local nested<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 20,
				tracks = {
					{
						kind = 'value',
						interpolation = 'step',
						apply = function(target, value)
							target.nested_value = value
						end,
						keys = {
							{ time_ms = 0, value = 7 },
						},
					},
				},
			}
			local child<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'nested',
						start_time_ms = 20,
						duration_ms = 20,
						sequence = nested,
					},
				},
				tracks = {
					{
						kind = 'value',
						interpolation = 'step',
						binding = 'camera',
						apply = function(target, value)
							target.value = value
						end,
						keys = {
							{ time_ms = 0, value = 10 },
							{ time_ms = 50, value = 20 },
						},
					},
					{
						kind = 'event',
						keys = {
							{ time_ms = 0, event = 'child.zero', direction = 'forward' },
							{ time_ms = 80, event = 'child.backward', direction = 'backward' },
						},
					},
					{
						kind = 'tag',
						name = 'active',
						tag = 'child_active',
						start = { time_ms = 20 },
						['end'] = { time_ms = 80 },
					},
				},
			}

			local timelines<const> = timeline_component.new(owner,{clock_mode='manual'})
			timelines:on_attach()
			timelines:register('parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 300,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 50,
						duration_ms = 100,
						sequence = child,
					},
				},
			})
			timelines:play('parent', { bindings = { camera = camera } })
			assert(camera.value == 0 and event_count == 0)
			timelines:tick_gameplay(50)
			assert(camera.value == 10 and event_count == 1 and not owner:has_tag('child_active'))
			timelines:tick_gameplay(25)
			assert(camera.value == 10 and owner:has_tag('child_active') and owner.nested_value == 7)
			timelines:tick_gameplay(30)
			assert(camera.value == 20 and owner:has_tag('child_active'))
			timelines:tick_gameplay(45)
			assert(camera.value == 20 and not owner:has_tag('child_active'))
			timelines:seek_time('parent', 75)
			assert(camera.value == 10 and owner:has_tag('child_active') and event_count == 1)
			timelines:scrub_time('parent', 150)
			assert(camera.value == 20 and not owner:has_tag('child_active') and event_count == 1)
			timelines:stop('parent')
			camera.value = 0
			timelines:play('parent', { bindings = { camera = camera } })
			timelines:advance_time_to('parent', 75)
			assert(camera.value == 10 and owner:has_tag('child_active') and owner.nested_value == 7 and event_count == 2)
			timelines:stop('parent')
			camera.value = 0
			timelines:play('parent', { bindings = { camera = camera } })
			timelines:tick_gameplay(200)
			assert(camera.value == 20 and not owner:has_tag('child_active') and owner.nested_value == 7 and event_count == 3)
			timelines:stop('parent')
			timelines:register('reverse_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 200,
				playback_mode = 'pingpong',
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 50,
						duration_ms = 100,
						sequence = child,
					},
				},
			})
			timelines:play('reverse_parent', { bindings = { camera = camera } })
			timelines:tick_gameplay(200)
			timelines:tick_gameplay(51)
			assert(backward_count == 0 and not owner:has_tag('child_active'))
			timelines:tick_gameplay(20)
			assert(backward_count == 1 and owner:has_tag('child_active') and camera.value == 20)
			timelines:tick_gameplay(60)
			assert(not owner:has_tag('child_active') and camera.value == 10)
			timelines:tick_gameplay(20)
			assert(not owner:has_tag('child_active'))
			timelines:stop('reverse_parent')
			local events_before_scaled<const> = event_count
			timelines:register('scaled_parent', {
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 25,
						clip_in_ms = 25,
						time_scale = 2,
						sequence = child,
					},
				},
			})
			timelines:play('scaled_parent', { bindings = { camera = camera } })
			assert(camera.value == 10 and owner:has_tag('child_active') and event_count == events_before_scaled)
			timelines:tick_gameplay(25)
			assert(camera.value == 20 and not owner:has_tag('child_active') and event_count == events_before_scaled)

			local position_value<const> = function(target, value)
				target.value = value
			end
			local position_child<const> = function(start_value, end_value, tag)
				return {
					continuous = true, phase = 'presentation',
					duration_ms = 100,
					bindings = { 'target' },
					tracks = {
						{
							kind = 'value',
							binding = 'target',
							interpolation = 'step',
							apply = position_value,
							keys = {
								{ time_ms = 0, value = start_value },
								{ time_ms = 100, value = end_value },
							},
						},
						{
							kind = 'tag',
							name = 'active',
							tag = tag,
							start = { time_ms = 0 },
							['end'] = { time_ms = 100 },
						},
					},
				}
			end
			local starting_child<const> = position_child(20, 20, 'starting_active')
			local ending_child<const> = position_child(10, 15, 'ending_active')
			local overlay_child<const> = position_child(30, 30, 'overlay_active')
			local ending_target<const> = { value = 0 }
			local layered_target<const> = { value = 0 }
			timelines:register('positioned_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 300,
				bindings = { 'ending_target', 'layered_target' },
				subsequences = {
					{
						id = 'starting',
						start_time_ms = 100,
						duration_ms = 100,
						bindings = { target = 'layered_target' },
						sequence = starting_child,
					},
					{
						id = 'ending',
						start_time_ms = 0,
						duration_ms = 100,
						bindings = { target = 'ending_target' },
						sequence = ending_child,
					},
					{
						id = 'overlay',
						start_time_ms = 50,
						duration_ms = 100,
						bindings = { target = 'layered_target' },
						sequence = overlay_child,
					},
					{
						id = 'later_a',
						start_time_ms = 240,
						duration_ms = 10,
						bindings = { target = 'layered_target' },
						sequence = overlay_child,
					},
					{
						id = 'later_b',
						start_time_ms = 270,
						duration_ms = 10,
						bindings = { target = 'layered_target' },
						sequence = overlay_child,
					},
				},
			})
			timelines:play('positioned_parent', {
				bindings = {
					ending_target = ending_target,
					layered_target = layered_target,
				},
			})
			timelines:seek_time('positioned_parent', 100)
			assert(ending_target.value == 15 and layered_target.value == 30)
			assert(not owner:has_tag('ending_active'))
			assert(owner:has_tag('starting_active') and owner:has_tag('overlay_active'))
			timelines:scrub_time('positioned_parent', 225)
			assert(not owner:has_tag('starting_active') and not owner:has_tag('overlay_active'))
			timelines:stop('positioned_parent')
		end,
		time_warp = function()

			local owner<const> = setmetatable({ id = 'timeline_time_warp_test' }, world_object)
			world_object._initialize(owner)
			owner:add_tag('tag_ownership_probe')
			owner:_retain_tag('tag_ownership_probe')
			owner:remove_tag('tag_ownership_probe')
			assert(owner:has_tag('tag_ownership_probe'))
			owner:_release_tag('tag_ownership_probe')
			assert(not owner:has_tag('tag_ownership_probe'))
			owner:_retain_tag('tag_ownership_probe')
			owner:_retain_tag('tag_ownership_probe')
			owner:_release_tag('tag_ownership_probe')
			assert(owner:has_tag('tag_ownership_probe'))
			owner:_release_tag('tag_ownership_probe')
			assert(not owner:has_tag('tag_ownership_probe'))

			local zero_count = 0
			local backward_count = 0
			local nested_forward_count = 0
			local nested_backward_count = 0
			owner:on({
				event = 'child.zero',
				handler = function()
					zero_count = zero_count + 1
				end,
			})
			owner:on({
				event = 'child.backward',
				handler = function()
					backward_count = backward_count + 1
				end,
			})
			owner:on({
				event = 'nested.forward',
				handler = function()
					nested_forward_count = nested_forward_count + 1
				end,
			})
			owner:on({
				event = 'nested.backward',
				handler = function()
					nested_backward_count = nested_backward_count + 1
				end,
			})

			local nested<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 20,
				tracks = {
					{
						kind = 'event',
						keys = {
							{ time_ms = 10, event = 'nested.forward', direction = 'forward' },
							{ time_ms = 10, event = 'nested.backward', direction = 'backward' },
						},
					},
					{
						kind = 'value',
						interpolation = 'step',
						apply = function(target, value)
							target.nested_value = value
						end,
						keys = {
							{ time_ms = 0, value = 1 },
							{ time_ms = 10, value = 2 },
						},
					},
				},
			}
			local child<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'nested',
						start_time_ms = 20,
						duration_ms = 20,
						sequence = nested,
					},
				},
				tracks = {
					{
						kind = 'value',
						interpolation = 'step',
						binding = 'camera',
						apply = function(target, value)
							target.value = value
						end,
						keys = {
							{ time_ms = 0, value = 10 },
							{ time_ms = 50, value = 20 },
						},
					},
					{
						kind = 'event',
						keys = {
							{ time_ms = 0, event = 'child.zero', direction = 'forward' },
							{ time_ms = 80, event = 'child.backward', direction = 'backward' },
						},
					},
					{
						kind = 'tag',
						name = 'active',
						tag = 'child_active',
						start = { time_ms = 20 },
						['end'] = { time_ms = 80 },
					},
				},
			}

			local camera<const> = { value = 0 }
			local timelines<const> = timeline_component.new(owner,{clock_mode='manual'})
			timelines:on_attach()

			local root_loop_count = 0
			timelines:register('root_loop', {
				frames = timeline_module.range(1),
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'loop',
				apply = function(_target, _value, _params, evaluation)
					if evaluation.wrapped then
						assert(evaluation.boundary == timeline_module.playback_boundary.loop)
						assert(not evaluation.initial)
						root_loop_count = root_loop_count + 1
					end
				end,
			})
			timelines:play('root_loop')
			timelines:tick_gameplay(125)
			assert(root_loop_count == 1)
			timelines:stop('root_loop')

			local loop_count = 0
			local loop_finished_count = 0
			timelines:register('loop_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						playback_mode = 'loop',
						on_loop = function(_target, evaluation)
							assert(evaluation.boundary == timeline_module.playback_boundary.loop)
							loop_count = loop_count + 1
						end,
						on_finished = function()
							loop_finished_count = loop_finished_count + 1
						end,
						sequence = child,
					},
				},
			})
			timelines:play('loop_parent', { bindings = { camera = camera } })
			assert(zero_count == 1 and camera.value == 10)
			timelines:tick_gameplay(225)
			assert(zero_count == 3 and nested_forward_count == 2)
			assert(camera.value == 10 and owner.nested_value == 1 and owner:has_tag('child_active'))
			assert(loop_count == 2 and loop_finished_count == 0)
			timelines:tick_gameplay(25)
			assert(nested_forward_count == 3 and camera.value == 20 and not owner:has_tag('child_active'))
			assert(loop_count == 2 and loop_finished_count == 1)

			local crossed_finished_count = 0
			timelines:register('crossed_finish_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				subsequences = {
					{
						id = 'child',
						start_time_ms = 20,
						duration_ms = 20,
						sequence = nested,
						on_finished = function()
							crossed_finished_count = crossed_finished_count + 1
						end,
					},
				},
			})
			timelines:play('crossed_finish_parent')
			timelines:tick_gameplay(50)
			assert(crossed_finished_count == 1)
			timelines:seek_time('crossed_finish_parent', 0)
			timelines:seek_time('crossed_finish_parent', 50)
			assert(crossed_finished_count == 1)
			timelines:stop('crossed_finish_parent')

			local seek_loop_count = 0
			local seek_finished_count = 0
			timelines:register('seek_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						playback_mode = 'loop',
						on_loop = function()
							seek_loop_count = seek_loop_count + 1
						end,
						on_finished = function()
							seek_finished_count = seek_finished_count + 1
						end,
						sequence = child,
					},
				},
			})
			local zero_before_seek<const> = zero_count
			local nested_before_seek<const> = nested_forward_count
			timelines:play('seek_parent', { bindings = { camera = camera } })
			timelines:seek_time('seek_parent', 225)
			assert(zero_count == zero_before_seek + 1 and nested_forward_count == nested_before_seek)
			assert(seek_loop_count == 0 and seek_finished_count == 0)
			assert(camera.value == 10 and owner.nested_value == 1 and owner:has_tag('child_active'))
			timelines:scrub_time('seek_parent', 125)
			assert(zero_count == zero_before_seek + 1 and nested_forward_count == nested_before_seek)
			assert(seek_loop_count == 0 and seek_finished_count == 0 and camera.value == 10)
			timelines:seek_time('seek_parent', 250)
			assert(seek_loop_count == 0 and seek_finished_count == 0 and not owner:has_tag('child_active'))
			timelines:stop('seek_parent')

			local backward_before_reverse<const> = backward_count
			local nested_backward_before_reverse<const> = nested_backward_count
			timelines:register('reverse_loop_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						clip_in_ms = 250,
						time_scale = -1,
						playback_mode = 'loop',
						sequence = child,
					},
				},
			})
			timelines:play('reverse_loop_parent', { bindings = { camera = camera } })
			assert(camera.value == 20 and owner:has_tag('child_active'))
			timelines:tick_gameplay(225)
			assert(backward_count == backward_before_reverse + 2)
			assert(nested_backward_count == nested_backward_before_reverse + 3)
			assert(camera.value == 10 and owner.nested_value == 1 and owner:has_tag('child_active'))
			timelines:tick_gameplay(25)
			assert(not owner:has_tag('child_active'))

			local zero_before_pingpong<const> = zero_count
			local backward_before_pingpong<const> = backward_count
			local nested_forward_before_pingpong<const> = nested_forward_count
			local nested_backward_before_pingpong<const> = nested_backward_count
			local pingpong_turn_count = 0
			local pingpong_finished_count = 0
			timelines:register('pingpong_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						playback_mode = 'pingpong',
						on_turn = function(_target, evaluation)
							assert(evaluation.boundary == timeline_module.playback_boundary.turn)
							pingpong_turn_count = pingpong_turn_count + 1
						end,
						on_finished = function()
							pingpong_finished_count = pingpong_finished_count + 1
						end,
						sequence = child,
					},
				},
			})
			timelines:play('pingpong_parent', { bindings = { camera = camera } })
			timelines:tick_gameplay(225)
			assert(zero_count == zero_before_pingpong + 1)
			assert(backward_count == backward_before_pingpong + 1)
			assert(nested_forward_count == nested_forward_before_pingpong + 1)
			assert(nested_backward_count == nested_backward_before_pingpong + 1)
			assert(camera.value == 10 and owner.nested_value == 1 and owner:has_tag('child_active'))
			assert(pingpong_turn_count == 2 and pingpong_finished_count == 0)
			timelines:tick_gameplay(25)
			assert(nested_forward_count == nested_forward_before_pingpong + 2)
			assert(camera.value == 20 and not owner:has_tag('child_active'))
			assert(pingpong_turn_count == 2 and pingpong_finished_count == 1)

			local frame_last_count = 0
			local frame_backward_count = 0
			local frame_tag_start_count = 0
			local frame_tag_end_count = 0
			owner:on({
				event = 'frame.last',
				handler = function()
					frame_last_count = frame_last_count + 1
				end,
			})
			owner:on({
				event = 'frame.backward',
				handler = function()
					frame_backward_count = frame_backward_count + 1
				end,
			})
			owner:on({
				event = 'timeline.tag.frame_active.start',
				handler = function()
					frame_tag_start_count = frame_tag_start_count + 1
				end,
			})
			owner:on({
				event = 'timeline.tag.frame_active.end',
				handler = function()
					frame_tag_end_count = frame_tag_end_count + 1
				end,
			})
			local frame_child<const> = {
				frames = timeline_module.range(5),
				frame_duration = 20,
				tracks = {
					{
						kind = 'event',
						keys = {
							{ frame = 4, event = 'frame.last', direction = 'backward' },
							{ frame = 3, event = 'frame.backward', direction = 'backward' },
						},
					},
					{
						kind = 'tag',
						name = 'frame_active',
						tag = 'frame_active',
						start = { frame = 1 },
						['end'] = { frame = 4 },
					},
				},
			}
			timelines:register('frame_reverse_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 250,
						clip_in_ms = 250,
						time_scale = -1,
						playback_mode = 'loop',
						sequence = frame_child,
					},
				},
			})
			timelines:play('frame_reverse_parent')
			assert(owner:has_tag('frame_active'))
			timelines:tick_gameplay(225)
			assert(frame_last_count == 2 and frame_backward_count == 2)
			assert(frame_tag_start_count == 2 and frame_tag_end_count == 2)
			assert(owner:has_tag('frame_active'))
			timelines:tick_gameplay(25)
			assert(not owner:has_tag('frame_active'))

			local zero_before_crossed<const> = zero_count
			local nested_before_crossed<const> = nested_forward_count
			timelines:register('crossed_loop_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 250,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 50,
						duration_ms = 200,
						playback_mode = 'loop',
						sequence = child,
					},
				},
			})
			timelines:play('crossed_loop_parent', { bindings = { camera = camera } })
			timelines:tick_gameplay(250)
			assert(zero_count == zero_before_crossed + 3)
			assert(nested_forward_count == nested_before_crossed + 2)
			assert(not owner:has_tag('child_active'))

			local zero_before_active_source<const> = zero_count
			local nested_before_active_source<const> = nested_forward_count
			timelines:register('active_source_parent', {
				continuous = true, phase = 'presentation',
				duration_ms = 150,
				bindings = { 'camera' },
				subsequences = {
					{
						id = 'child',
						start_time_ms = 50,
						duration_ms = 100,
						clip_in_ms = 25,
						playback_mode = 'loop',
						sequence = child,
					},
				},
			})
			timelines:play('active_source_parent', { bindings = { camera = camera } })
			timelines:tick_gameplay(150)
			assert(zero_count == zero_before_active_source + 1)
			assert(nested_forward_count == nested_before_active_source + 1)
			assert(not owner:has_tag('child_active'))

			local initial_backward_count = 0
			local turn_backward_count = 0
			local origin_forward_count = 0
			owner:on({
				event = 'direction.initial_backward',
				handler = function()
					initial_backward_count = initial_backward_count + 1
				end,
			})
			owner:on({
				event = 'direction.turn_backward',
				handler = function()
					turn_backward_count = turn_backward_count + 1
				end,
			})
			owner:on({
				event = 'direction.origin_forward',
				handler = function()
					origin_forward_count = origin_forward_count + 1
				end,
			})
			local direction_child<const> = {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				tracks = {
					{
						kind = 'event',
						keys = {
							{ time_ms = 50, event = 'direction.initial_backward', direction = 'backward' },
							{ time_ms = 100, event = 'direction.turn_backward', direction = 'backward' },
							{ time_ms = 0, event = 'direction.origin_forward', direction = 'forward' },
						},
					},
				},
			}
			timelines:register('initial_reverse_loop', {
				continuous = true, phase = 'presentation',
				duration_ms = 10,
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 10,
						clip_in_ms = 50,
						time_scale = -1,
						playback_mode = 'loop',
						sequence = direction_child,
					},
				},
			})
			timelines:play('initial_reverse_loop')
			assert(initial_backward_count == 1)
			timelines:stop('initial_reverse_loop')
			timelines:register('initial_pingpong_turn', {
				continuous = true, phase = 'presentation',
				duration_ms = 10,
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 10,
						clip_in_ms = 100,
						playback_mode = 'pingpong',
						sequence = direction_child,
					},
				},
			})
			timelines:play('initial_pingpong_turn')
			assert(turn_backward_count == 1)
			timelines:stop('initial_pingpong_turn')
			timelines:register('initial_reverse_pingpong_origin', {
				continuous = true, phase = 'presentation',
				duration_ms = 10,
				subsequences = {
					{
						id = 'child',
						start_time_ms = 0,
						duration_ms = 10,
						time_scale = -1,
						playback_mode = 'pingpong',
						sequence = direction_child,
					},
				},
			})
			timelines:play('initial_reverse_pingpong_origin')
			assert(origin_forward_count == 1)
			timelines:stop('initial_reverse_pingpong_origin')

			local play_policy_count = 0
			local seek_policy_count = 0
			local scrub_policy_count = 0
			owner:on({
				event = 'policy.play',
				handler = function()
					play_policy_count = play_policy_count + 1
				end,
			})
			owner:on({
				event = 'policy.seek',
				handler = function()
					seek_policy_count = seek_policy_count + 1
				end,
			})
			owner:on({
				event = 'policy.scrub',
				handler = function()
					scrub_policy_count = scrub_policy_count + 1
				end,
			})
			timelines:register('event_update_policy', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				tracks = {
					{
						kind = 'event',
						keys = {
							{ time_ms = 20, event = 'policy.play', direction = 'both' },
						},
					},
					{
						kind = 'event',
						fire_on_seek = true,
						keys = {
							{ time_ms = 40, event = 'policy.seek', direction = 'both' },
						},
					},
					{
						kind = 'event',
						fire_on_scrub = true,
						keys = {
							{ time_ms = 60, event = 'policy.scrub', direction = 'both' },
						},
					},
				},
			})
			timelines:play('event_update_policy')
			timelines:seek_time('event_update_policy', 50)
			assert(play_policy_count == 0 and seek_policy_count == 1 and scrub_policy_count == 0)
			timelines:scrub_time('event_update_policy', 80)
			assert(play_policy_count == 0 and seek_policy_count == 1 and scrub_policy_count == 1)
			timelines:seek_time('event_update_policy', 0)
			assert(play_policy_count == 0 and seek_policy_count == 2 and scrub_policy_count == 1)
			timelines:advance_time_to('event_update_policy', 80)
			assert(play_policy_count == 1 and seek_policy_count == 3 and scrub_policy_count == 2)
			timelines:scrub_time('event_update_policy', 0)
			assert(play_policy_count == 1 and seek_policy_count == 3 and scrub_policy_count == 3)
			timelines:stop('event_update_policy')

			local chain_owner<const> = setmetatable({ id = 'timeline_completion_chain_test' }, world_object)
			world_object._initialize(chain_owner)
			local chain_timelines<const> = timeline_component.new(chain_owner,{clock_mode='manual'})
			chain_timelines:on_attach()
			chain_timelines:register('successor', {
				continuous = true, phase = 'presentation',
				duration_ms = 40,
				playback_mode = 'once',
			})
			chain_timelines:register('predecessor', {
				continuous = true, phase = 'presentation',
				duration_ms = 20,
				playback_mode = 'once',
			})
			chain_timelines:play('predecessor', nil, function(target)
				target.timelines:play('successor')
			end)
			chain_timelines:tick_gameplay(20)
			assert(chain_timelines:get('successor').position_ms == 0,
			'completion successor consumed its predecessor delta')
			chain_timelines:tick_gameplay(20)
			assert(chain_timelines:get('successor').position_ms == 20)

			local mutation_owner<const> = setmetatable({ id = 'timeline_lane_mutation_test' }, world_object)
			world_object._initialize(mutation_owner)
			local mutation_timelines<const> = timeline_component.new(mutation_owner,{clock_mode='manual'})
			mutation_timelines:on_attach()
			mutation_owner:on({
				event = 'timeline.replace_peer',
				handler = function()
					mutation_timelines:stop('peer')
					mutation_timelines:play('replacement')
				end,
			})
			mutation_timelines:register('source', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'once',
				tracks = {
					{
						kind = 'event',
						keys = {
							{ time_ms = 20, event = 'timeline.replace_peer', direction = 'forward' },
						},
					},
				},
			})
			mutation_timelines:register('peer', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'once',
			})
			mutation_timelines:register('replacement', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'once',
			})
			mutation_timelines:play('source')
			mutation_timelines:play('peer')
			mutation_timelines:tick_gameplay(20)
			assert(not mutation_timelines:get('peer').playing)
			assert(mutation_timelines:get('replacement').position_ms == 0)
			mutation_timelines:tick_gameplay(20)
			assert(mutation_timelines:get('source').position_ms == 40)
			assert(mutation_timelines:get('replacement').position_ms == 20)

			local rate_owner<const> = setmetatable({ id = 'timeline_play_rate_test' }, world_object)
			world_object._initialize(rate_owner)
			local rate_timelines<const> = timeline_component.new(rate_owner,{clock_mode='manual'})
			rate_timelines:on_attach()
			rate_timelines:register('scaled', {
				continuous = true, phase = 'presentation',
				duration_ms = 100,
				playback_mode = 'once',
			})
			rate_timelines:play('scaled', {
				play_rate = 0.5,
				snap_to_start = false,
			})
			rate_timelines:tick_gameplay(40)
			assert(rate_timelines:get('scaled').position_ms == 20,
			'non-identity play rate did not scale the scheduled transport delta')
			rate_timelines:set_play_rate('scaled', 2)
			rate_timelines:tick_gameplay(10)
			assert(rate_timelines:get('scaled').position_ms == 40,
			'dynamic play-rate change did not retain the current source position')
			rate_timelines:seek_time('scaled', 60)
			rate_timelines:tick_gameplay(10)
			assert(rate_timelines:get('scaled').position_ms == 80,
			'play rate rewrote or discarded an explicit source-time position')
			rate_timelines:stop('scaled')
			rate_timelines:play('scaled')
			rate_timelines:tick_gameplay(10)
			assert(rate_timelines:get('scaled').position_ms == 10,
			'a later default play inherited the previous playback rate')
		end,
	},
}
