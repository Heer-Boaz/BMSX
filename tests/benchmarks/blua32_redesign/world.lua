module<entry>
import type { row } from 'model'
bss phase: u32
bss result: u32[8]

-- WORLD_CPU_SETUP is prepended by run.ts, using the existing production fixture.
local simulation<const> = require('simulation')
*phase = 1
simulation.install()
local driver<const> = simulation.system.new()
*phase = 2
simulation.reset(2, 3)
*phase = 3
world:start()
local state<const> = simulation.state
assert(state.count == 512 and #simulation.actors() == 512)
*phase = 4
driver:update()
assert(state.steps == 1 and state.work == 512 and state.events == 0)
result[0], result[1] = state.count, state.checksum
result[2], result[3] = unbox<row>(simulation.actors()[1].state).stats.visits, unbox<row>(simulation.actors()[512].state).stats.visits
*phase = 5
-- A real second selection/restart crosses allocation debt with ordinary GC enabled.
simulation.reset(2, 3)
assert(#simulation.actors() == 512)
*phase = 6
driver:update()
assert(state.checksum == 3030768 and state.steps == 1)
*phase = 7
collectgarbage('collect')
assert(#simulation.actors() == 512 and unbox<row>(simulation.actors()[1].state).stats.visits == 1)
result[4] = #simulation.actors()
*phase = 8
world:clear()
assert(#simulation.actors() == 0)
*phase = 9
collectgarbage('collect')
result[5] = #simulation.actors()
result[6], result[7] = state.steps, state.work
*phase = 10
halt_until_irq
