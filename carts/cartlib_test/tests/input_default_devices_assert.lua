local clock<const> = require('cartlib/clock')
local input<const> = require('cartlib/input/input')
return {
	kind = 'integration',
	tests = {
		keyboard_and_pointer_belong_to_player_one = function(t)
			t:wait_until('cartlib fixture', function() return cartlib_test_ready end, 120)
			input.add_player(1)
			input.add_player(2)
			-- A context without a keyboard leaves player 2 with the pad alone.
			input.push_context(2, 'pad_only', nil, { left = { 'left' } })
			local left<const> = { input.bind(1, clock.frame, 'left[p]'), input.bind(2, clock.frame, 'left[p]') }
			local right<const> = { input.bind(1, clock.frame, 'right[p]'), input.bind(2, clock.frame, 'right[p]') }
			t:down('ArrowLeft')
			t:down('ArrowRight')
			t:wait_until('player 1 reads the keyboard', function() return left[1]() and right[1]() end, 10)
			assert(not left[2]() and not right[2](), 'player 2 reads the keyboard')
			t:up('ArrowLeft')
			t:up('ArrowRight')
			t:wait_until('released', function() return not left[1]() and not right[1]() end, 10)
			t:down('left', 2)
			t:down('right', 2)
			t:wait_until('player 2 reads the second pad', function() return left[2]() and right[2]() end, 10)
			assert(not left[1]() and not right[1](), 'player 1 reads the second pad')
			t:up('left', 2)
			t:up('right', 2)
		end,
	},
}
