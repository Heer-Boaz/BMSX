local library<const> = require('cartlib/behaviour_tree/library')
local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local result<const> = require('cartlib/behaviour_tree/result')
local running<const>, success<const>, failure<const> = result.running, result.success, result.failure

local update<const> = function(tree) return tree.evaluate(tree.owner, tree) end
-- A timeline that does not come to its end.
local playing<const> = function() return { playing = true } end

local plant<const> = function(definition, owner)
	library.register('tree', definition)
	return bt_component.new(owner, 'tree'), owner
end

-- Work that goes on until something breaks it off, and that counts both.
local work<const> = function(name, decorators)
	return {
		type = 'task',
		decorators = decorators,
		task = {
			execute = function(self)
				self.doing = name
				self.starts = (self.starts or 0) + 1
				return running
			end,
			tick = function() return running end,
			abort = function(self) self.aborts = (self.aborts or 0) + 1 end,
		},
	}
end

local when<const> = function(name, observer_aborts)
	return { type = 'condition', decorator = { evaluate = function(self) return self[name] end }, observer_aborts = observer_aborts }
end

local is_set<const> = function(key, observer_aborts)
	return { type = 'blackboard', key = key, operation = 'is_set', observer_aborts = observer_aborts }
end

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
					assert(tree.evaluate(walker, tree) ~= success)
					assert(walker.steps == (round - 1) * 3 + step)
				end
				assert(tree.evaluate(walker, tree) == success)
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
				assert(tree.evaluate(chooser, tree) == failure)
				chooser.considerations[name] = 0.5
				for _ = 1, 20 do
					assert(tree.evaluate(chooser, tree) == success)
					assert(chooser.chosen == name)
				end
			end
		end,
		a_random_choice_goes_on_with_another_child_until_one_works = function()
			local try<const> = function(name)
				return { type = 'task', decorators = { when('is_awake') }, task = { execute = function(self)
					self.tried[#self.tried + 1] = name
					return name == self.works and success or failure
				end } }
			end
			local choices<const>, children<const> = {}, {}
			for index, name in ipairs({ 'pull', 'push', 'kick' }) do
				children[index] = try(name)
				choices[index] = { weight = index, child = children[index], consideration = function(self)
					assert(self.is_awake)
					return 1
				end }
			end
			for _, root in ipairs({
				{ type = 'random_selector', children = children }, { type = 'weighted_random_selector', choices = choices },
			}) do
				local tree<const>, thief<const> = plant({ root = root }, { is_awake = true })
				for _ = 1, 20 do
					thief.tried, thief.works = {}, 'push'
					assert(update(tree) == success and thief.tried[#thief.tried] == 'push')
					thief.tried, thief.works = {}, nil
					assert(update(tree) == failure and #thief.tried == 3)
					assert(thief.tried[1] ~= thief.tried[2] and thief.tried[2] ~= thief.tried[3])
				end
				thief.tried, thief.is_awake = {}, false
				assert(update(tree) == failure and #thief.tried == 0)
			end
		end,
		the_most_useful_child_that_works_is_chosen = function()
			local choice<const> = function(name, need)
				return {
					utility = function(self) assert(self[need] ~= nil) return self[need] end,
					child = { type = 'task', decorators = { {
						type = 'condition', decorator = { evaluate = function(self) return self[need] ~= nil end },
					} }, task = { execute = function(self)
						self.doing = name
						return self.fails ~= name and success or failure
					end } },
				}
			end
			local tree<const>, villager<const> = plant({ root = { type = 'utility_selector', choices = {
				choice('eat', 'hunger'), choice('sleep', 'tiredness'), choice('work', 'duty'),
			} } }, { hunger = 0.2, tiredness = 0.7, duty = 0.5 })
			local does<const> = function(name)
				villager.doing = nil
				return update(tree) == success and villager.doing == name
			end
			assert(does('sleep'))
			villager.fails = 'sleep'
			assert(does('work'))
			villager.hunger, villager.tiredness = 0.5, nil
			assert(does('eat'))
			villager.hunger, villager.duty = nil, 0
			assert(does('work'))
			villager.duty = nil
			assert(update(tree) == failure)
		end,
		a_running_choice_is_left_for_one_that_is_enough_better = function()
			local needs<const> = function(name) return function(self) return self[name] end end
			local tree<const>, villager<const> = plant({ root = {
				type = 'utility_selector', reconsider = { interval_ticks = 3, commitment = 1.5 },
				choices = {
					{ utility = needs('hunger'), child = work('eat') },
					{ utility = needs('duty'), child = { type = 'timeline', timeline_id = 'work' } },
				},
			} }, { hunger = 0.2, duty = 0.4, stops = 0 })
			villager.timelines = { get = playing, play = function() end, stop = function() villager.stops = villager.stops + 1 end }
			local wait<const> = function() for _ = 1, 3 do update(tree) end end
			update(tree)
			villager.hunger = 0.6
			wait()
			assert(villager.stops == 0)
			villager.hunger = 0.7
			update(tree)
			update(tree)
			assert(villager.stops == 0)
			update(tree)
			assert(villager.stops == 1 and villager.doing == 'eat')
			villager.duty = 1
			wait()
			assert(not villager.aborts)
			villager.hunger = 0.5
			wait()
			assert(villager.aborts == 1)
		end,
		a_better_branch_takes_over_as_soon_as_it_can = function()
			local tree<const>, guard<const> = plant({ root = { type = 'selector', children = {
				work('chase', { when('sees_thief', 'both') }), work('patrol'),
			} } }, { sees_thief = false })
			update(tree)
			assert(guard.doing == 'patrol' and guard.starts == 1)
			guard.sees_thief = true
			update(tree)
			assert(guard.doing == 'chase' and guard.aborts == 1)
			update(tree)
			assert(guard.starts == 2 and guard.aborts == 1)
			guard.sees_thief = false
			update(tree)
			assert(guard.doing == 'patrol' and guard.aborts == 2)
		end,
		a_branch_that_failed_waits_for_its_condition_to_come_true_again = function()
			local key<const> = blackboard.key('thief')
			for _, watch in ipairs({ when('sees_thief', 'lower_priority'), is_set(key, 'lower_priority') }) do
				local tree<const>, guard<const> = plant({ blackboard = { key }, root = { type = 'selector', children = {
					{ type = 'task', decorators = { watch }, task = { execute = function(self)
						self.attempts = self.attempts + 1
						return failure
					end } },
					work('patrol'),
				} } }, { attempts = 0 })
				local see<const> = function(thief)
					guard.sees_thief = thief ~= nil
					tree.blackboard:set(key, thief)
					update(tree)
				end
				see('red')
				assert(guard.attempts == 1 and guard.doing == 'patrol')
				see('blue')
				see('green')
				assert(guard.attempts == 1 and guard.starts == 1)
				see(nil)
				see('red')
				assert(guard.attempts == 2 and guard.starts == 2 and guard.aborts == 1)
			end
		end,
		all_decorators_must_admit_a_branch_that_takes_over = function()
			local key<const> = blackboard.key('thief')
			local tree<const>, guard<const> = plant({ blackboard = { key }, root = { type = 'selector', children = {
				work('chase', { is_set(key, 'lower_priority'), when('is_awake') }), work('patrol'),
			} } }, { is_awake = false })
			update(tree)
			tree.blackboard:set(key, 'red')
			update(tree)
			assert(guard.doing == 'patrol' and not guard.aborts)
			tree.blackboard:set(key, nil)
			update(tree)
			guard.is_awake = true
			update(tree)
			assert(guard.doing == 'patrol')
			tree.blackboard:set(key, 'red')
			update(tree)
			assert(guard.doing == 'chase' and guard.aborts == 1)
		end,
		conditions_count_while_a_timeline_plays = function()
			local key<const> = blackboard.key('thief')
			local dance<const> = function(decorators)
				return { type = 'timeline', timeline_id = 'dance', decorators = decorators }
			end
			local see<const> = function(tree, sees)
				tree.owner.sees_thief = sees
				tree.blackboard:set(key, sees and 'red' or nil)
				update(tree)
			end
			local new_dancer<const> = function()
				local dancer<const> = { stops = 0 }
				dancer.timelines = { get = playing, play = function() end, stop = function() dancer.stops = dancer.stops + 1 end }
				return dancer
			end
			for _, watch in ipairs({ when('sees_thief', 'lower_priority'), is_set(key, 'lower_priority') }) do
				local tree<const>, dancer<const> = plant({ blackboard = { key }, root = { type = 'selector', children = {
					work('chase', { watch }), dance(),
				} } }, new_dancer())
				see(tree, false)
				see(tree, false)
				assert(dancer.stops == 0)
				see(tree, true)
				assert(dancer.stops == 1 and dancer.doing == 'chase')
			end
			for _, watch in ipairs({ when('sees_thief', 'self'), is_set(key, 'self') }) do
				local tree<const>, dancer<const> = plant({ blackboard = { key }, root = { type = 'selector', children = {
					dance({ watch }), work('patrol'),
				} } }, new_dancer())
				see(tree, true)
				see(tree, true)
				assert(dancer.stops == 0)
				see(tree, false)
				assert(dancer.stops == 1 and dancer.doing == 'patrol')
			end
		end,
		a_condition_only_counts_at_the_start_unless_it_observes = function()
			local tree<const>, guard<const> = plant({ root = {
				type = 'task', decorators = { when('is_awake') },
				task = { tick = function(self) self.steps = self.steps + 1 return running end },
			} }, { is_awake = true, steps = 0 })
			update(tree)
			guard.is_awake = false
			update(tree)
			assert(guard.steps == 2)
		end,
		a_new_value_starts_the_running_branch_again = function()
			local key<const> = blackboard.key('thief')
			local watch<const> = is_set(key, 'self')
			watch.notify_observer = 'value_change'
			local tree<const>, guard<const> = plant({ blackboard = { key }, root = work('chase', { watch }) }, {})
			tree.blackboard:set(key, 'red')
			update(tree)
			update(tree)
			assert(guard.starts == 1)
			tree.blackboard:set(key, 'blue')
			update(tree)
			assert(guard.starts == 2 and guard.aborts == 1)
			tree.blackboard:set(key, nil)
			assert(update(tree) == failure and guard.aborts == 2)
		end,
		only_a_selector_with_a_fixed_order_has_lower_priorities = function()
			for _, node_type in ipairs({ 'sequence', 'random_selector' }) do
				local is_registered<const> = pcall(library.register, 'tree', { root = {
					type = node_type, children = { work('chase', { when('sees_thief', 'lower_priority') }), work('patrol') },
				} })
				assert(not is_registered)
			end
		end,
	},
}
