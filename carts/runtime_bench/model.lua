module<const>

-- Deterministic gameplay state, independent of presentation and host time.
export record velocity
	x: i32
	y: i32
end

export record stats
	energy: i32
	visits: i32
	pulses: i32
end

export record row
	index: i32
	x: i32
	y: i32
	velocity: velocity
	stats: stats
	history: array<i32>
end

local model<const> = {}

function model.new(index: i32, generation: i32): row effects(alloc)
	return row {
		index = index,
		x = (index * 17 + generation * 3) % 304,
		y = (index * 29 + generation * 5) % 160,
		velocity = velocity { x = index % 3 + 1, y = index % 2 + 1 },
		stats = stats { energy = 100 + index % 31, visits = 0, pulses = 0 },
		history = array<i32>(8),
	}
end

function model.pulse(row: row, pulse: i32): () effects(write_heap)
	local stats<const>: stats = row.stats
	stats.energy = (stats.energy + pulse + row.index) % 257
	stats.pulses = stats.pulses + 1
end

function model.step(row: row, step: i32): i32 effects(write_heap, trap)
	local velocity<const>: velocity = row.velocity
	row.x = (row.x + velocity.x) % 304
	row.y = (row.y + velocity.y) % 160
	local stats<const>: stats = row.stats
	stats.visits = stats.visits + 1
	stats.energy = (stats.energy + row.x + row.y + row.index) % 257
	row.history[(step & 7) + 1] = stats.energy
	if (step + row.index) % 23 == 0 then
		velocity.x, velocity.y = velocity.y, velocity.x
	end
	return (row.x * 17 + row.y * 31 + stats.energy * 7 + stats.visits + stats.pulses * 13) & 0x7fffffff
end

return model
