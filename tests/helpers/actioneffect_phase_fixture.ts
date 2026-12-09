import { WORLD_ACTOR_FIXTURE } from './world_actor_fixture';

/**
 * Executed against real World membership and the ActionEffect component.
 * Gameplay time advances through World updates; the host sets 1 ms per vblank.
 */
export const ACTIONEFFECT_PHASE_ENTRY = `
local effects<const> = require('cartlib/actioneffects')
local component_type<const> = require('cartlib/actioneffects/actioneffect_component')
${WORLD_ACTOR_FIXTURE}
local blueprint<const> = require('fixture/effects')
local advance_to<const> = function(ms)
	while fixture_world.gameplay_time_ms() < ms do
		fixture_world.update()
	end
end
local owner<const> = fixture_spawn('phase.actor', {
	gate_tags = { ready = true }, states = { ['/ready'] = true },
	tag_checks = 0, state_checks = 0, bindings = 0,
	calculations = 0, gate_calls = 0, runs = 0,
	calculated_cooldown = 7, accept = false, result_event = false,
	state_machines = {},
}, { component_type.new })
owner.emitted_count = 0
fixture_world.start()
advance_to(100)
function owner:has_tag(tag)
	self.tag_checks = self.tag_checks + 1
	return self.gate_tags[tag] == true
end
function owner.state_machines:bind_state_path(path)
	owner.bindings = owner.bindings + 1
	return path
end
function owner.state_machines:matches_state(path)
	owner.state_checks = owner.state_checks + 1
	return owner.states[path] == true
end
function owner:emit(event, payload)
	self.emitted_count = self.emitted_count + 1
	self.emitted_event = event
	self.emitted_payload = payload
end
local component<const> = owner.actioneffects
component:grant_effect('fixture.first')
component:on_activate()
local effect<const> = component.effects['fixture.first']
assert(effect.definition == blueprint and owner.bindings == 2, 'grant binds the authored state paths')
assert(component:cooldown_remaining('fixture.first') == 10, 'initial cooldown starts at grant time')
component:activate('fixture.first')
component:activate('fixture.first')
assert(effect.active_count == 2 and component.periodic_effect_count == 1 and effect.next_execution_ms == 120, 'activation is refcounted')
assert(not component:trigger('fixture.first'), 'initial cooldown rejects a trigger')
assert(owner.tag_checks == 0 and owner.state_checks == 0 and owner.gate_calls == 0 and owner.calculations == 0, 'cooldown precedes all gates')

advance_to(110)
assert(not component:trigger('fixture.first'), 'custom gate rejects after tag and state requirements')
assert(owner.tag_checks == 2 and owner.state_checks == 2 and owner.gate_calls == 1 and owner.calculations == 0, 'rejection does not calculate a cooldown')
owner.accept = true
assert(component:trigger('fixture.first', 'first'), 'trigger accepted')
assert(owner.runs == 1 and owner.last_payload == 'first' and owner.emitted_count == 0, 'false handler event suppresses configured emit')
assert(owner.calculations == 1 and effect.cooldown_pending and effect.pending_cooldown_ms == 7 and effect.cooldown_until_ms == 110, 'deferred duration overrides static cooldown without committing')
owner.calculated_cooldown = 19
advance_to(113)
component:commit_cooldown('fixture.first')
assert(effect.cooldown_until_ms == 120 and owner.calculations == 1 and effect.cooldown_pending == nil, 'deferred duration is consumed at commit time')
advance_to(114)
component:commit_cooldown('fixture.first')
assert(effect.cooldown_until_ms == 133 and owner.calculations == 2, 'explicit commit without pending duration calculates again')

owner.accept = false
owner.gate_tags.ready = false
owner.gate_tags.blocked = true
owner.states['/ready'] = false
owner.states['/blocked'] = true
advance_to(120)
component:tick_periodic()
assert(owner.runs == 2 and owner.last_payload == nil and effect.next_execution_ms == 140, 'periodic execution calls the handler directly')
assert(owner.tag_checks == 4 and owner.state_checks == 4 and owner.gate_calls == 2 and owner.calculations == 2, 'periodic execution bypasses gates and cooldown calculation')
assert(effect.cooldown_until_ms == 133 and effect.cooldown_pending == nil, 'periodic execution does not commit cooldown')
component:deactivate('fixture.first')
component:tick_periodic()
assert(component.periodic_effect_count == 1, 'one remaining activation retains periodic presence')
component:deactivate('fixture.first')
component:tick_periodic()
assert(component.periodic_effect_count == 0 and effect.periodic_index == nil, 'last release removes periodic presence at its tick')

advance_to(200)
owner.accept = true
owner.gate_tags.ready = true
owner.gate_tags.blocked = false
owner.states['/ready'] = true
owner.states['/blocked'] = false
owner.result_event = nil
owner.result_payload = nil
owner.calculated_cooldown = nil
assert(component:trigger('fixture.first', 'input'), 'nil calculated duration does not fall back to the static cooldown')
assert(owner.emitted_event == 'default.event' and owner.emitted_payload == 'input', 'nil handler results retain configured event and input payload')
component:commit_cooldown('fixture.first')
assert(effect.cooldown_until_ms == nil, 'nil pending duration clears cooldown instead of using static 50')
owner.result_event = 'changed.event'
owner.result_payload = false
assert(component:trigger('fixture.first', 'discarded'), 'custom handler result accepted')
assert(owner.emitted_count == 2 and owner.emitted_event == 'changed.event' and owner.emitted_payload == false, 'non-nil results replace event and payload independently')
component:commit_cooldown('fixture.first')

owner.calculated_cooldown = 11
component:commit_cooldown('fixture.first')
advance_to(212)
component:trigger('fixture.first')
component:activate('fixture.first')
local rebound<const> = {
	period_ms = 9, initial_cooldown_ms = 999, cooldown_ms = 99,
	required_state_paths = { '/new' }, event = 'rebound.event',
}
effects.register_effect('fixture.first', rebound)
assert(component.effects['fixture.first'] == effect and effect.definition == rebound, 'public registration rebinds the existing admitted component record')
assert(effect.active_count == 1 and component.periodic_effect_count == 1 and effect.next_execution_ms == 221, 'rebind replans an active period from current gameplay time')
assert(effect.cooldown_until_ms == 211 and effect.cooldown_pending and effect.pending_cooldown_ms == 11, 'rebind retains cooldown and pending duration and does not reapply initial cooldown')
assert(owner.bindings == 3 and effect.required_states[1] == '/new' and effect.blocked_states == nil, 'rebind replaces bound requirements')
advance_to(215)
component:commit_cooldown('fixture.first')
assert(effect.cooldown_until_ms == 226, 'old pending duration survives rebind and commits from the new time')
advance_to(221)
component:tick_periodic()
assert(owner.emitted_event == 'rebound.event' and effect.next_execution_ms == 230, 'rebound periodic definition executes without its unmet state requirement')
advance_to(226)
owner.states['/new'] = true
assert(component:trigger('fixture.first'), 'rebound trigger passes its new requirements at the cooldown deadline')
assert(effect.cooldown_until_ms == 325 and effect.cooldown_pending == nil, 'non-deferred trigger commits its authored static cooldown immediately')
owner:mark_for_disposal()
return true
`;
