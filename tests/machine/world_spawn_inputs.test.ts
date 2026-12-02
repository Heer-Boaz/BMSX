import { asClosure, valuePayload } from '../../machine/ts/machine/cpu/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { createCartlibCaseRom } from '../helpers/cartlib_cpu';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { WORLD_CPU_MODULES as modules, WORLD_CPU_SETUP as setup } from '../helpers/world_cpu';

for (const optLevel of [3] as const) {
	const rom = createCartlibCaseRom(setup, { optLevel, modules });
	rom.test(`World and Scene consume inputs before invoking owner-only construction hooks (O${optLevel})`, `
world:start()

local shared<const> = { score = 12 }
local actor<const> = {}
function actor:ctor(...)
 assert(select('#', ...) == 0, 'construction passed a second options representation')
 assert(self.world == world and self.definition_id == 'inputs.actor')
 self.initial_health = self.health
 assert(self.health ~= nil and self.team == 'player')
end
prefab.define({def_id='inputs.actor',
 class=setmetatable(actor, {__index=world_object}),
 defaults={ health = 10, team = 'player', shared = shared }})

local first<const> = world:spawn('inputs.actor')
local second<const> = world:spawn('inputs.actor', nil)
assert(first.initial_health == 10 and second.initial_health == 10)
assert(first.health == 10 and first.visible and first.shared == shared)
assert(registry:get(first.id) == first and registry:get(second.id) == second)

local input<const> = { health = 0, visible = false, shared = shared }
local explicit<const> = world:spawn('inputs.actor', input)
assert(explicit.initial_health == 0 and explicit.health == 0 and not explicit.visible)
assert(input.team == nil and explicit.shared == shared)
input.health = 7
local reused<const> = world:spawn('inputs.actor', input)
assert(reused.initial_health == 7 and reused.health == 7 and explicit.health == 0)
shared.score = 23
assert(explicit.shared.score == 23 and reused.shared.score == 23)

scenes.register('inputs.scene', { objects = {} })
local scene<const> = scenes.create('inputs.scene')
local member<const> = scene:spawn('inputs.actor')
assert(member.scene == scene and member.health == 10 and member.shared == shared)
assert(member.initial_health == first.initial_health and #scene.objects.items == 1)
assert(registry:get(member.id) == member)
scene:dispose()
assert(member.world == nil and #scene.objects.items == 0)

world:_open_mutation_barrier()
local pending<const> = world:spawn('inputs.actor')
assert(pending.health == 10 and pending.initial_health == first.initial_health)
assert(registry:get(pending.id) == nil and not pending.active)
world:_commit_mutation_barrier()
assert(registry:get(pending.id) == pending and pending.active)
world:clear()
`);

	const omittedCase = rom.add(`
world:start()

prefab.define({def_id='inputs.group',
 class=world_object,
 defaults={ id = 'inputs.reused' }})
local input<const> = {}
probe = {
 omitted = function(count)
  for index = 1, count do world:spawn('inputs.group'):mark_for_disposal() end
 end,
 explicit = function(count)
  for index = 1, count do world:spawn('inputs.group', input):mark_for_disposal() end
 end,
}
`);
	test(`Omitted spawn options have the same guest allocation cost as reused explicit input (O${optLevel})`, () => {
		const cpu = rom.run(omittedCase);
		const probe = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
		const omitted = asClosure(cpu.gc.tables.getStringKey(probe, cpu.stringPool.find('omitted')!), cpu.gc);
		const state = captureCpuCheckpoint(cpu);
		const implicitProfile = profileWarmGuestKernel(cpu, omitted, 32);
		restoreCpuCheckpoint(cpu, state);
		const restored = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
		const explicit = asClosure(cpu.gc.tables.getStringKey(restored, cpu.stringPool.find('explicit')!), cpu.gc);
		const explicitProfile = profileWarmGuestKernel(cpu, explicit, 32);
		// Fixed identity and immediate retirement isolate input admission from
		// ID-string growth; the control reuses one real caller-owned input.
		assert.equal(implicitProfile.reservations, explicitProfile.reservations);
		assert.equal(implicitProfile.reservedBytes, explicitProfile.reservedBytes);
	});

	const hooksCase = rom.add(`
world:start()

local input<const> = {}
local actor<const> = {}
function actor:initialize(...)
 assert(self.world == world and select('#', ...) == 0)
end
function actor:ctor(...)
 assert(self.world == world and select('#', ...) == 0)
end
prefab.define({def_id='inputs.plain',
 class=world_object,
 defaults={ id = 'inputs.reused' }})
prefab.define({def_id='inputs.hooks',
 class=setmetatable(actor, {__index=world_object}),
 defaults={ id = 'inputs.reused' }})
probe = {
 plain = function(count)
  for index = 1, count do world:spawn('inputs.plain', input):mark_for_disposal() end
 end,
 hooks = function(count)
  for index = 1, count do world:spawn('inputs.hooks', input):mark_for_disposal() end
 end,
}
`);
	test(`Construction hooks do not allocate an owner-forwarding context (O${optLevel})`, () => {
		const cpu = rom.run(hooksCase);
		const probe = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
		const plain = asClosure(cpu.gc.tables.getStringKey(probe, cpu.stringPool.find('plain')!), cpu.gc);
		const state = captureCpuCheckpoint(cpu);
		const plainProfile = profileWarmGuestKernel(cpu, plain, 32);
		restoreCpuCheckpoint(cpu, state);
		const restored = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
		const hooks = asClosure(cpu.gc.tables.getStringKey(restored, cpu.stringPool.find('hooks')!), cpu.gc);
		const hookProfile = profileWarmGuestKernel(cpu, hooks, 32);
		assert.equal(hookProfile.reservations, plainProfile.reservations);
		assert.equal(hookProfile.reservedBytes, plainProfile.reservedBytes);
	});

	const layeredCase = rom.add(`
world:start()
local observed = 0
local actor<const> = { ctor = function(self)
 assert(self.value == 20 and self.enabled == false and self.shared.marker == 7)
 observed = observed + 1
end }
prefab.define({def_id='inputs.layered',class=setmetatable(actor,{__index=world_object})})
local shared<const> = { marker = 7 }
scenes.register('inputs.authored', {objects={{member_id='actor',definition_id='inputs.layered',
 options={id='inputs.reused',value=20,enabled=false,shared=shared}}}})
scenes.register('inputs.overridden', {objects={{member_id='actor',definition_id='inputs.layered',
 options={id='inputs.reused',value=10,enabled=true,shared=shared}}}})
local authored<const> = scenes.create('inputs.authored')
local overridden<const> = scenes.create('inputs.overridden')
local overrides<const> = { value = 20, enabled = false }
probe = {
 authored = function(count)
  for index=1,count do authored:spawn_member('actor'):mark_for_disposal() end
 end,
 overridden = function(count)
  for index=1,count do overridden:spawn_member('actor',overrides):mark_for_disposal() end
  assert(overridden.definition.members_by_id.actor.options.value == 10
   and overrides.shared == nil and overrides.id == nil)
 end,
}
`);
	test(`Scene overrides reach final objects without allocating a merged input table (O${optLevel})`, t => {
		const cpu = rom.run(layeredCase);
		const kernel = (name: string) => {
			const probe = valuePayload(cpu.getGlobalByKey(cpu.stringPool.find('probe')!));
			return asClosure(cpu.gc.tables.getStringKey(probe, cpu.stringPool.find(name)!), cpu.gc);
		};
		const state = captureCpuCheckpoint(cpu);
		const authored = profileWarmGuestKernel(cpu, kernel('authored'), 32);
		restoreCpuCheckpoint(cpu, state);
		const overridden = profileWarmGuestKernel(cpu, kernel('overridden'), 32);
		assert.equal(overridden.reservations, authored.reservations);
		assert.equal(overridden.requestedBytes, authored.requestedBytes);
		t.diagnostic(JSON.stringify({ authored, overridden }));
	});
}
