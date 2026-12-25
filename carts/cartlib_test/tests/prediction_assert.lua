local prediction<const> = require('cartlib/util/prediction')

local doors<const> = { 'front', 'back', 'window' }
local is_near<const> = function(chance, value) return math.abs(chance - value) < 0.001 end
local see<const> = function(model, situation, door, times)
	for _ = 1, times do model:observe(situation, door) end
end

return { kind = 'unit', tests = {
	nothing_is_known_at_first = function()
		local chances<const> = prediction.new(doors, 0.9):expect({ 'night' })
		for _, door in ipairs(doors) do assert(is_near(chances[door], 1 / 3)) end
	end,
	it_gets_surer_with_each_time_but_never_certain = function()
		local thief<const>, before = prediction.new(doors, 1), 1 / 3
		for _ = 1, 50 do
			thief:observe({ 'night' }, 'window')
			local chances<const> = thief:expect({ 'night' })
			assert(chances.window > before and chances.window < 1)
			assert(is_near(chances.front + chances.back + chances.window, 1))
			before = chances.window
		end
		assert(before > 0.95)
	end,
	once_is_no_habit = function()
		local thief<const> = prediction.new(doors, 0.9)
		thief:observe({ 'night' }, 'window')
		assert(thief:expect({ 'night' }).window < 0.7)
	end,
	who_does_anything_at_all_is_hard_to_foresee = function()
		local steady<const>, fickle<const> = prediction.new(doors, 1), prediction.new(doors, 1)
		for index = 1, 12 do
			steady:observe({ 'night' }, 'window')
			fickle:observe({ 'night' }, doors[index % 3 + 1])
		end
		for _, door in ipairs(doors) do assert(fickle:expect({ 'night' })[door] < 0.4) end
		assert(steady:expect({ 'night' }).window > 0.9)
	end,
	a_situation_has_its_own_habit = function()
		local thief<const> = prediction.new(doors, 1)
		for _ = 1, 8 do
			thief:observe({ 'day' }, 'front')
			thief:observe({ 'night' }, 'window')
		end
		assert(thief:expect({ 'day' }).front > 0.7)
		assert(thief:expect({ 'night' }).window > 0.7)
	end,
	a_new_situation_starts_from_the_more_general_one = function()
		local thief<const> = prediction.new(doors, 1)
		see(thief, { 'night', 'dry' }, 'window', 6)
		local night<const> = thief:expect({ 'night' }).window
		assert(is_near(thief:expect({ 'night', 'raining' }).window, night))
		see(thief, { 'night', 'raining' }, 'back', 6)
		assert(thief:expect({ 'night', 'raining' }).back > 0.6)
		assert(thief:expect({ 'night', 'dry' }).window > 0.7)
	end,
	an_old_habit_fades_only_when_asked_to = function()
		local forgets<const>, remembers<const> = prediction.new(doors, 0.8), prediction.new(doors, 1)
		for _, thief in ipairs({ forgets, remembers }) do
			see(thief, { 'night' }, 'window', 20)
			see(thief, { 'night' }, 'back', 12)
		end
		assert(forgets:expect({ 'night' }).back > 0.7)
		assert(remembers:expect({ 'night' }).window > 0.6)
	end,
} }
