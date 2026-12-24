local library<const> = require('cartlib/behaviour_tree/library')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local result<const> = require('cartlib/behaviour_tree/result')
local success<const>, failure<const> = result.success, result.failure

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
		a_random_choice_leaves_out_what_its_consideration_rules_out = function()
			local choice<const> = function(name)
				return {
					weight = 2,
					consideration = function(self) return self.considerations[name] end,
					child = { type = 'task', task = { execute = function(self)
						self.chosen = name
						return success
					end } },
				}
			end
			library.register('chooser', { root = {
				type = 'weighted_random_selector', choices = { choice('walk'), choice('strike') },
			} })
			local chooser<const> = {}
			local tree<const> = bt_component.new(chooser, 'chooser')
			for _, name in ipairs({ 'walk', 'strike' }) do
				chooser.considerations = { walk = 0, strike = 0 }
				assert(tree.evaluate(chooser, tree, tree.operand) == failure)
				chooser.considerations[name] = 0.5
				for _ = 1, 20 do
					assert(tree.evaluate(chooser, tree, tree.operand) == success)
					assert(chooser.chosen == name)
				end
			end
		end,
	},
}
