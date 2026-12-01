import type { row } from 'model'

local simulation<const> = require('simulation')
local expected_checksums<const> = { 1726556469, 1659401335, 831473187 }
local registry<const> = require('cartlib/registry')
local world<const> = require('cartlib/world/world')

local snapshot<const> = function()
	local state<const> = runtime_bench
	assert(state.finished and state.steps == 256 and state.work == state.count * 256,
		'fixed run did not complete its declared update work')
	assert(state.events == state.count * 32 and state.replacements == 16,
		'event/lifecycle work changed, or retired listeners survived replacement')
	local captured<const> = { checksum = state.checksum, rows = {} }
	local rows<const>: array<row?> = unbox<array<row?>>(state.rows)
	local actors<const> = simulation.actor_view.objects
	local actor_ids<const>: array<string?> = unbox<array<string?>>(state.actor_ids)
	local count<const> = state.mode == 1 and #rows or #actors
	assert(count == state.count, 'world admission/disposal changed live population')
	for index = 1, count do
		local row<const>: row = unbox<row>(state.mode == 1 and box(rows[index]) or actors[index].state)
		local values<const> = { row.x, row.y, row.velocity.x, row.velocity.y,
			row.stats.energy, row.stats.visits, row.stats.pulses }
		for slot = 1, 8 do values[7 + slot] = box(row.history[slot]) end
		captured.rows[row.index] = values
		if state.mode ~= 1 then
			assert(registry:get(unbox<string>(box(actor_ids[row.index]))) == actors[index], 'registry identity differs from live view')
			if row.stats.visits ~= 0 then
				assert((not not actors[index]:has_tag('charged')) == (row.stats.energy >= 128), 'property/tag publication drifted')
			end
		end
	end
	return captured
end

local compare<const> = function(expected, actual)
	assert(actual.checksum == expected.checksum, 'drawing or object dispatch changed the simulation checksum')
	for index = 1, #expected.rows do
		for field = 1, 15 do
			assert(actual.rows[index][field] == expected.rows[index][field], 'mode/restart changed a raw gameplay field')
		end
	end
end

local exercise<const> = function(t, size)
	local pad<const> = size == 2 and 1 or nil
	local workload_ticks<const> = size == 3 and 3000 or 2000
	t:wait_until('real BIOS/cartlib boot', function() return runtime_bench_ready end, 500)
	for selected = 2, size do
		t:press(pad and 'up' or 'ArrowUp', 3, pad)
		t:wait_until('larger population', function() return runtime_bench.size_index == selected end, 300)
	end
	assert(runtime_bench.mode == 3 and runtime_bench.size_index == size)
	t:wait_until('draw workload complete', function() return runtime_bench.finished end, workload_ticks)
	-- finished is written inside the tick group; the final replacement and
	-- registry publication become observable only after its mutation barrier.
	t:at_boundary(world:request_mutation_boundary(), 120)
	local expected<const> = snapshot()
	assert(expected.checksum == expected_checksums[size], 'fixed workload result changed')
	t:log(string.format('runtime_bench rows=%d checksum=%d', runtime_bench.count, expected.checksum))
	if size == 1 then t:capture('world-draw-complete') end
	t:press(pad and 'left' or 'ArrowLeft', 3, pad)
	t:wait_until('no-draw selection', function() return runtime_bench.mode == 2 end, 120)
	t:wait_until('no-draw workload complete', function() return runtime_bench.finished end, workload_ticks)
	t:at_boundary(world:request_mutation_boundary(), 120)
	compare(expected, snapshot())
	t:press(pad and 'left' or 'ArrowLeft', 3, pad)
	t:wait_until('plain selection', function() return runtime_bench.mode == 1 end, 120)
	t:wait_until('plain workload complete', function() return runtime_bench.finished end, workload_ticks)
	t:at_boundary(world:request_mutation_boundary(), 120)
	compare(expected, snapshot())
	local generation<const> = runtime_bench.generation
	t:press(pad and 'a' or 'KeyX', 3, pad)
	t:wait_until('physical restart', function() return runtime_bench.generation == generation + 1 end, 120)
	t:wait_until('repeat workload complete', function() return runtime_bench.finished end, workload_ticks)
	t:at_boundary(world:request_mutation_boundary(), 120)
	compare(expected, snapshot())
	t:wait_ticks(5)
	compare(expected, snapshot())
end

return {
	kind = 'integration',
	-- Each case performs four complete 256-update runs and compares all 15
	-- fields of every row. Fixture grants also include entry-time input binding
	-- in the BIOS compiler before the next game statement can accept a command.
	-- The unchanged Table reference needs 44,676,757 cycles even at 16 rows.
	phase_cycles = {
		['small: physical selection, render independence and restart'] = 67737600,
		['medium: physical selection, render independence and restart'] = 135475200,
		['broad: physical selection, render independence and restart'] = 270950400,
	},
	tests = {
		['small: physical selection, render independence and restart'] = function(t) exercise(t, 1) end,
		['medium: physical selection, render independence and restart'] = function(t) exercise(t, 2) end,
		['broad: physical selection, render independence and restart'] = function(t) exercise(t, 3) end,
	},
}
