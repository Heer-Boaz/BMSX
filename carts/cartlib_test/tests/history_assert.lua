local history<const> = require('cartlib/util/history')
local library<const> = require('cartlib/behaviour_tree/library')
local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local result<const> = require('cartlib/behaviour_tree/result')

local update<const> = function(tree) return tree.evaluate(tree.owner, tree, tree.operand) end

-- A keeper sees the ball where it was `reaction` updates ago, and dives when it comes near.
local reaction<const> = 4
local ball_seen<const> = blackboard.key('ball_seen', false)
local watch_ball<const> = { on_tick = function(self, execution)
	self.sights:advance().x = self.ball_x
	execution.blackboard:set(ball_seen, self.sights:ago(reaction).x)
end }
local keeper<const> = {
	blackboard = { ball_seen },
	root = {
		type = 'selector',
		services = { { service = watch_ball, interval = { period_units = 1, units_per_tick = 1 }, tick_on_search_start = true } },
		children = {
			{
				type = 'task',
				task = { execute = function(self) self.dives = true return result.running end },
				decorators = { {
					type = 'blackboard', key = ball_seen, operation = 'less', value = 50, observer_aborts = 'lower_priority',
				} },
			},
			{ type = 'task', task = { execute = function() return result.running end } },
		},
	},
}

return { kind = 'unit', tests = {
	it_gives_back_what_was_there_so_many_updates_ago = function()
		local path<const> = history.new(3, function() return { x = 0 } end)
		assert(path:ago(0).x == 0 and path:ago(2).x == 0)
		for x = 1, 7 do
			path:advance().x = x
			assert(path:ago(0).x == x and path:ago(1).x == x - 1 and path:ago(2).x == math.max(x - 2, 0))
		end
	end,
	a_keeper_dives_as_late_as_he_reacts = function()
		library.register('keeper', keeper)
		local self<const> = { ball_x = 100, sights = history.new(reaction + 1, function() return { x = 100 } end) }
		local tree<const> = bt_component.new(self, 'keeper')
		for _ = 1, 3 do update(tree) end
		self.ball_x = 40
		for _ = 1, reaction do
			update(tree)
			assert(not self.dives)
		end
		update(tree)
		assert(self.dives)
	end,
} }
