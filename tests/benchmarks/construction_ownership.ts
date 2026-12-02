import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_test_harness';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { WORLD_CPU_MODULES, WORLD_CPU_SETUP } from '../helpers/world_cpu';
import { asClosure } from '../../machine/ts/machine/cpu/value';

// Invoke through npm run test:exec. Only the named Lua owners vary; the
// compiler/CPU and all other dependencies are identical in both measurements.
const { values } = parseArgs({ options: {
	baseline: { type: 'string', default: 'ecb204e4b17d0bf96fed19a5d0129b38ee89df30' },
	iterations: { type: 'string', default: '32' },
} });
const iterations = Number(values.iterations);
assert.ok(Number.isSafeInteger(iterations) && iterations > 0);
const baseline = execFileSync('git', ['rev-parse', '--verify', `${values.baseline}^{commit}`], { encoding: 'utf8' }).trim();
const owners = ['cartlib/world/scene', 'cartlib/world/world', 'cartlib/fsm/fsm'];
const source = (path: string, previous: boolean) => previous
	? execFileSync('git', ['show', `${baseline}:${path}.lua`], { encoding: 'utf8' })
	: readFileSync(`${path}.lua`, 'utf8');

const workloads = {
	scene: WORLD_CPU_SETUP + `
world:start()
local actor<const> = {ctor=function(self) assert(self.value==20 and self.enabled==false) end}
prefab.define({def_id='construction.actor',class=setmetatable(actor,{__index=world_object})})
scenes.register('construction.scene',{objects={{member_id='actor',definition_id='construction.actor',
 options={id='construction.reused',value=10,enabled=true}}}})
local scene<const> = scenes.create('construction.scene')
local overrides<const> = {value=20,enabled=false}
function kernel(count)
 for index=1,count do scene:spawn_member('actor',overrides):mark_for_disposal() end
end
`,
	fsm: `
local fsm<const> = require('cartlib/fsm/fsm')
local children<const> = {}
for index=1,16 do children['state'..index]={} end
local definition<const> = fsm.state_definition.new('construction',{initial='state1',states=children})
local owner<const> = {id='owner'}
function kernel(count)
 for index=1,count do
  local machine<const> = fsm.state.new(definition,owner)
  assert(machine.current_state==machine.states.state1 and machine.states.state16.parent==machine)
  machine:reset()
  machine:dispose()
 end
end
`,
};

for (const [workload, code] of Object.entries(workloads)) {
	for (const previous of [true, false]) {
		const modules = [...WORLD_CPU_MODULES, ...owners.map(path => ({ path, source: source(path, previous) }))];
		const { cpu } = createCartlibProgramHarness(code, { optLevel: 3, modules });
		runGuestToHalt(cpu, 30_000_000);
		const kernel = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('kernel')!), cpu.gc);
		const result = profileWarmGuestKernel(cpu, kernel, iterations, 30_000_000);
		console.log(JSON.stringify({ workload, owners: previous ? baseline : 'working-tree',
			scope: 'O3 guest work and successful heap reservations; not physical A7 timing', ...result }));
	}
}
