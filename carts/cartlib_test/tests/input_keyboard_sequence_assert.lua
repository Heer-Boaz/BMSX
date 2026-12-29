local clock<const> = require('cartlib/clock')
local input<const> = require('cartlib/input/input')

-- Matches on the last key and on none before it.
local type_keys<const> = function(t, keys, matches)
	for index = 1, #keys do
		local matched = false
		t:down(keys[index])
		for _ = 1, 3 do
			t:wait_ticks(1)
			matched = matches() or matched
		end
		assert(matched == (index == #keys), 'the sequence matched at the wrong key')
		t:up(keys[index])
		t:wait_ticks(2)
	end
end

return {
	kind = 'integration',
	tests = {
		keyboard_sequences = function(t)
			t:wait_until('cartlib fixture', function() return cartlib_test_ready end, 120)
			input.add_player(1)
			type_keys(t, { 'KeyA', 'KeyA', 'KeyB', 'KeyA', 'KeyB' }, (input.bind_keyboard_sequence(1, clock.frame, { keyboard = 'abab' })))
			type_keys(t, { 'KeyA', 'Digit1', 'Enter' }, (input.bind_keyboard_sequence(1, clock.frame, { keyboard = 'a1', submit = true })))
		end,
	},
}
