local collider<const> = require('cartlib/collision/collider_2d_component')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local world_query<const> = require('cartlib/collision/world_query_2d')
local library<const> = require('cartlib/behaviour_tree/library')
local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local result<const> = require('cartlib/behaviour_tree/result')
local ranking<const> = require('cartlib/util/ranking')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')
local object_2d<const> = require('cartlib/world/object_2d')

local crates<const>, robots<const> = 1, 2
bss geometry: word[128]
local pool<const> = geometry_pool.new(geometry, 64, 8)
-- What stands here is 20 wide and 20 high, with its owner in the middle.
local define<const> = function(def_id, layer)
	prefab.define({ def_id = def_id, class = object_2d, components = { collider.factory({
		geometry_pool = pool, layer = layer, mask = 0, local_area = { left = -10, top = -10, right = 10, bottom = 10 },
	}) } })
end
define('cartlib_test.crate', crates)
define('cartlib_test.robot', robots)

local begin<const> = function()
	require('cartlib/gx/display').reset_320x240()
	world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1, frame_interval_vblanks = 1,
		ticks = {}, spaces = { 'yard' } })
	world.start()
end

local distance<const> = function(a, b) return math.abs(a.x - b.x) + math.abs(a.y - b.y) end

-- A soldier who hides from the hunter behind the crates. Near is better, and whether the hunter can
-- see a place is only asked until a good one is found.
local hide_out<const> = blackboard.key('hide_out', false)

local is_hidden<const> = function(soldier, place)
	soldier.looks = soldier.looks + 1
	return world_query.trace_line(soldier.hunter.x, soldier.hunter.y, place.x, place.y, crates) ~= nil
end

local choose_hide_out<const> = function(self, execution)
	local places<const> = self.places
	places:clear()
	for index = 1, #self.yard do
		local place<const> = self.yard[index]
		if distance(self, place) < 200 then places:add(place, -distance(self, place)) end
	end
	for index = 1, places.count do
		if is_hidden(self, places[index]) then
			execution.blackboard:set(hide_out, places[index])
			return result.success
		end
	end
	return result.failure
end

library.register('soldier', { blackboard = { hide_out }, root = { type = 'selector', children = {
	{ type = 'sequence', children = {
		{ type = 'task', task = { execute = choose_hide_out } },
		{ type = 'task', task = {
			execute = function(self, execution)
				local place<const> = execution.blackboard:get(hide_out)
				self.x, self.y = place.x, place.y
				return result.running
			end,
			tick = function() return result.running end,
		}, decorators = { { type = 'condition', observer_aborts = 'self', decorator = { evaluate = function(self, execution)
			return is_hidden(self, execution.blackboard:get(hide_out))
		end } } } },
	} },
	{ type = 'task', task = { execute = function(self) self.shots = self.shots + 1 return result.success end } },
} } })

return { kind = 'unit', tests = {
	a_soldier_hides_and_only_leaves_a_place_that_is_no_longer_good = function()
		begin()
		world.spawn('cartlib_test.crate', { x = 100, y = 60 })
		world.spawn('cartlib_test.crate', { x = 160, y = 60 })
		local open<const>, left<const>, right<const>, far<const> = { x = 60, y = 100 }, { x = 100, y = 80 }, { x = 160, y = 80 }, { x = 100, y = 900 }
		local soldier<const> = { x = 50, y = 100, yard = { far, right, open, left }, places = ranking.new(), hunter = { x = 100, y = 10 }, looks = 0, shots = 0 }
		local tree<const> = bt_component.new(soldier, 'soldier')
		local update<const> = function() soldier.looks = 0 tree.evaluate(soldier, tree, tree.operand) end
		local is_at<const> = function(place) return soldier.x == place.x and soldier.y == place.y end
		update()
		assert(is_at(left) and soldier.shots == 0) -- past the nearest one, which is in sight
		assert(soldier.looks == 3, soldier.looks .. ' looks') -- at the open place, at this one, and before he goes there
		-- Another place is nearer now, but this one is still good.
		soldier.yard[5] = { x = 100, y = 82 }
		soldier.hunter.x = 104
		update()
		assert(is_at(left) and soldier.looks == 1)
		-- The hunter comes round the crate.
		soldier.yard[5] = nil
		soldier.hunter.x, soldier.hunter.y = 40, 30
		for _ = 1, 3 do update() end
		assert(not is_at(left) and is_at(right), soldier.x .. ', ' .. soldier.y)
		-- And now the hunter stands where he sees them all.
		soldier.hunter.x, soldier.hunter.y = 130, 200
		soldier.shots = 0
		for _ = 1, 4 do update() end
		assert(soldier.shots >= 3, soldier.shots .. ' shots')
		world.clear()
	end,
	a_turret_shoots_at_the_weakest_that_it_can_hit = function()
		begin()
		world.spawn('cartlib_test.crate', { x = 100, y = 40 })
		local robot<const> = function(x, y, health)
			local new<const> = world.spawn('cartlib_test.robot', { x = x, y = y })
			new.health = health
			return new
		end
		local behind_the_crate<const>, strong<const>, weak<const> = robot(100, 80, 1), robot(40, 80, 9), robot(160, 80, 3)
		local targets<const> = ranking.new()
		local choose<const> = function()
			targets:clear()
			for _, each in ipairs({ strong, behind_the_crate, weak }) do
				if each.health > 0 then targets:add(each, -each.health) end
			end
			for index = 1, targets.count do
				local x<const>, y<const> = targets[index]:get_global_position()
				local _<const>, hit<const> = world_query.trace_line(100, 10, x, y, crates | robots)
				if hit.owner == targets[index] then return targets[index] end
			end
		end
		assert(choose() == weak)
		weak.health = 0
		assert(choose() == strong)
		world.clear()
	end,
} }
