local bool01<const> = require('cartlib/util/bool01')
local clamp<const> = require('cartlib/util/clamp')
local div_toward_zero<const> = require('cartlib/util/div_toward_zero')
local rect_overlaps<const> = require('cartlib/util/rect_overlaps')
local rol8<const> = require('cartlib/util/rol8')
local ranking<const> = require('cartlib/util/ranking')
local easing<const> = require('cartlib/easing')

return { kind = 'unit', tests = {
	helpers = function()
		assert(bool01(true) == 1 and bool01(false) == 0)
		assert(clamp(-2, 0, 10) == 0 and clamp(7, 0, 10) == 7 and clamp(12, 0, 10) == 10)
		assert(div_toward_zero(7, 3) == 2 and div_toward_zero(-7, 3) == -2)
		assert(rect_overlaps(0, 0, 10, 10, 5, 5, 1, 1))
		assert(not rect_overlaps(0, 0, 2, 2, 3, 3, 1, 1))
		assert(rol8(5) == 10 and rol8(128) == 1)
		assert(easing.arc01(0.25) == 0.5)
	end,
	the_best_comes_first_and_of_equals_the_first = function()
		local doors<const> = ranking.new()
		local order<const> = function()
			local names<const> = {}
			for index = 1, doors.count do names[index] = doors[index] end
			return table.concat(names, ' ')
		end
		doors:add('front', 2) doors:add('back', 5) doors:add('cellar', 2) doors:add('roof', -1) doors:add('side', 3)
		assert(order() == 'back side front cellar roof', order())
		doors:clear()
		assert(doors.count == 0)
		doors:add('window', 1) doors:add('chimney', 4)
		assert(order() == 'chimney window', order())
	end,
} }
