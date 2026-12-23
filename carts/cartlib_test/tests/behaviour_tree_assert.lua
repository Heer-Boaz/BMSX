local library<const> = require('cartlib/behaviour_tree/library')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local success<const> = require('cartlib/behaviour_tree/result').success

return {
	kind = 'unit',
	tests = {
		a_task_beside_a_wait_runs_for_its_duration = function()
			library.register('walker', { root = {
				type = 'simple_parallel',
				finish_mode = 'abort_background',
				main_task = { type = 'wait', duration_ticks = 3 },
				background_tree = { type = 'task', task = { execute = function(self)
					self.steps = self.steps + 1
					return success
				end } },
			} })
			local walker<const> = { steps = 0 }
			local tree<const> = bt_component.new(walker, 'walker')
			for round = 1, 2 do
				for step = 1, 3 do
					assert(tree.evaluate(walker, tree, tree.operand) ~= success)
					assert(walker.steps == (round - 1) * 3 + step)
				end
				assert(tree.evaluate(walker, tree, tree.operand) == success)
				assert(walker.steps == round * 3)
			end
		end,
	},
}
