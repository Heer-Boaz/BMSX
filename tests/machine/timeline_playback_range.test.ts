import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asClosure } from '../../machine/ts/machine/cpu/value';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { runGuestToHalt } from '../helpers/cpu_test_harness';
import { profileWarmGuestKernel } from '../helpers/guest_kernel';
import { IO_SYS_FRAME_MS_Q16 } from '../../machine/ts/spec/bmsx/io';

test('playback prefixes share compact frames and evaluators while transport/seek/completion stay local', () => {
	const { cpu } = createCartlibProgramHarness(`
local component<const> = require('cartlib/timeline/timeline_component')
local timeline<const> = require('cartlib/timeline/timeline')
local owner<const> = {value=-1,other=-1,events={emit=function() end}}
local timelines<const> = component.new(owner,{clock_mode='manual'})
local definition<const> = {
 phase='presentation',frames=timeline.range(12),frame_duration=10,
 apply=function(target,frame,params) target[params.field]=frame end,
}
local a<const> = timelines:define('a',definition)
local b<const> = timelines:define('b',definition)
local program<const> = a.program
assert(program==b.program and program.frames.__timelinerange and #program.frames==0)
local completions=0
local completed<const> = function() completions=completions+1 end
timelines:play('a',{frame_count=3,snap_to_start=false,params={field='value'}},completed)
timelines:play('b',{frame_count=7,snap_to_start=false,params={field='other'}},completed)
assert(a.last_frame==2 and a.duration_ms==30 and b.last_frame==6 and b.duration_ms==70
 and program.last_frame==11 and program.duration_ms==120
 and a.evaluate_play==b.evaluate_play and a.program==program)
timelines:tick_gameplay(30)
assert(owner.value==2 and owner.other==2 and a.playing and completions==0)
timelines:tick_gameplay(10)
assert(not a.playing and b.playing and owner.other==3 and completions==1)
timelines:seek('b',100)
assert(b.head==6 and owner.other==6)
timelines:seek_time('b',1000)
assert(b.position_ms==70 and b.head==6 and owner.other==6)
timelines:seek_to_end('a')
assert(a.position_ms==30 and a.head==2 and owner.value==2)
timelines:play('a',{frame_count=5,params={field='value'}})
assert(a.program==program and a.last_frame==4 and a.duration_ms==50 and owner.value==0)
timelines:stop('a')
timelines:play('a',{params={field='value'}})
assert(a.last_frame==11 and a.duration_ms==120 and a.program==program)
timelines:seek('a',8)
timelines:play('a',{frame_count=3,rewind=false,snap_to_start=false,params={field='value'}})
assert(a.head==2 and a.position_ms==30 and owner.value==2,
 'shortening retained playback must reconstruct its new boundary before another update')
local loop<const> = timelines:define('loop',{frames=timeline.range(12),frame_duration=10,playback_mode='loop'})
timelines:play('loop',{frame_count=3,snap_to_start=false})
timelines:tick_gameplay(100)
assert(loop.head==0 and loop.wrapped and loop.last_frame==2,
 'the selected loop updater used immutable length instead of the playback prefix')
local before<const> = a.program
local accepted<const> = pcall(function() timelines:play('a',{frame_count=0}) end)
assert(not accepted and a.program==before)
`, { optLevel: 3 });
	runGuestToHalt(cpu, 25_000_000);
});

test('prefix wraps clip frame/time events, tag lifetimes and child traversal at the actual entry boundary', () => {
	const { cpu } = createCartlibProgramHarness(`
local component<const> = require('cartlib/timeline/timeline_component')
local timeline<const> = require('cartlib/timeline/timeline')
local events<const> = {}
local owner<const> = {tags={},child_max=0,events={emit=function(_,event)
 events[event]=(events[event] or 0)+1
end}}
function owner:_retain_tag(tag) self.tags[tag]=(self.tags[tag] or 0)+1 end
function owner:_release_tag(tag)
 assert(self.tags[tag]~=nil and self.tags[tag]>0,'unbalanced tag lifetime at a playback wrap')
 self.tags[tag]=self.tags[tag]-1
end
local timelines<const> = component.new(owner,{clock_mode='manual'})
local entry<const> = timelines:define('loop',{
 phase='presentation',frames=timeline.range(12),frame_duration=10,playback_mode='loop',
 tracks={
  {kind='event',keys={{frame=0,event='origin',direction='forward'},
   {frame=8,event='late.frame',direction='forward'},{time_ms=80,event='late.time',direction='forward'}}},
  {kind='tag',name='carry',tag='carry',start={frame=1},['end']={frame=8}},
  {kind='tag',name='timecarry',tag='timecarry',start={time_ms=10},['end']={time_ms=80}},
  {kind='tag',name='late',tag='late',start={frame=8},['end']={frame=10}},
 },
 subsequences={
  {id='early',start_time_ms=0,duration_ms=100,sequence={phase='presentation',duration_ms=100,
   apply=function(target,_,_,evaluation)
    target.child_max=math.max(target.child_max,evaluation.time_ms)
   end}},
  {id='late',start_time_ms=80,duration_ms=10,sequence={phase='presentation',duration_ms=10,
   tracks={{kind='event',keys={{time_ms=0,event='late.child',direction='forward'}}}}}},
 },
})
timelines:play('loop',{frame_count=3,snap_to_start=false})
timelines:tick_gameplay(20)
assert(entry.head==1 and owner.tags.carry==1 and owner.tags.timecarry==1,
 'initial tag admission: '..entry.head..','..tostring(owner.tags.carry)..','..tostring(owner.tags.timecarry))
timelines:tick_gameplay(20)
assert(entry.head==0 and owner.tags.carry==0 and owner.tags.timecarry==0,
 'a tag whose authored end is clipped must leave the prior cycle')
assert(events.origin==2 and events['timeline.tag.carry.start']==1
 and events['timeline.tag.timecarry.start']==1,
 'wrap event counts: '..tostring(events.origin)..','..tostring(events['timeline.tag.carry.start'])..','..tostring(events['timeline.tag.timecarry.start']))
timelines:tick_gameplay(90)
assert(entry.head==0 and events.origin==5 and owner.child_max==30,
 'nested traversal escaped the selected time boundary')
assert(events['late.frame']==nil and events['late.time']==nil and events['late.child']==nil
 and events['timeline.tag.late.start']==nil and events['timeline.tag.carry.end']==nil
 and events['timeline.tag.timecarry.end']==nil and owner.tags.late==nil,
 'a prefix wrap traversed or synthesized authored work outside its boundary')
assert(owner.tags.carry==0 and owner.tags.timecarry==0, 'later wraps retained tag counts')
`, { optLevel: 3 });
	runGuestToHalt(cpu, 25_000_000);
});

test('Pietious HUD replays retained programs and parameters without a heap reservation', t => {
	const { cpu } = createCartlibProgramHarness(`
local ui_module<const> = require('ui')
local component<const> = require('cartlib/timeline/timeline_component')
local timeline<const> = require('cartlib/timeline/timeline')
require('cartlib/clock').configure_tick_intervals(1,1)
ui_module.define_ui_fsm()
local owner<const> = setmetatable({player={status={health=48,weapon_level=48}},
 visual={set_draw_function=function() end}},ui_module.ui)
function owner:get_component(_) return self.visual end
owner.timelines=component.new(owner,{clock_mode='manual'})
local health<const> = owner.timelines:define('ui.tl.health',ui_definition.timelines['ui.tl.health'].def)
local weapon<const> = owner.timelines:define('ui.tl.weapon',ui_definition.timelines['ui.tl.weapon'].def)
owner:ctor()
local health_program<const>, weapon_program<const> = health.program,weapon.program
assert(health_program.frame_builder==nil and weapon_program.frame_builder==nil
 and health_program.frames.__timelinerange and health_program.length==97)
local event<const> = {value=48}
function animate_hud(count)
 for i=1,count do
  event.value=i%2==0 and 48 or 24
  owner:animate_health_change(nil,event)
  owner.timelines:tick_gameplay(10000)
  assert(owner.hud_health_level==event.value and not health.playing)
 end
 assert(health.program==health_program and weapon.program==weapon_program
  and health.evaluate_play==health_program.evaluate_play)
end
-- The previous dynamic-frame path remains valid for genuinely dynamic frame
-- contents. Exercise that real implementation as a construction-cost control.
local legacy_owner<const> = {hud_health_level=48}
local legacy<const> = component.new(legacy_owner,{clock_mode='manual'})
legacy:define('meter',{
 phase='presentation',frames=function(params) return timeline.range(params.frame_count) end,
 apply=health_program.apply_function,
})
function animate_dynamic(count)
 for i=1,count do
  local target<const> = i%2==0 and 48 or 24
  local current<const> = legacy_owner.hud_health_level
  legacy:play('meter',{snap_to_start=false,params={from=current,
   direction=target>current and 1 or -1,frame_count=math.abs(target-current)*2+1}})
  legacy:tick_gameplay(10000)
  assert(legacy_owner.hud_health_level==target)
 end
end
-- Restarting a partly played meter uses its displayed value, while the other
-- meter retains its own parameters and immutable evaluator.
event.value=24; owner:animate_health_change(nil,event)
owner.timelines:tick_gameplay(60)
local partial<const> = owner.hud_health_level
assert(partial<48 and partial>24)
event.value=40; owner:animate_weapon_change(nil,event)
event.value=48; owner:animate_health_change(nil,event)
assert(owner.health_playback.params.from==partial and owner.weapon_playback.params.from==48)
owner.timelines:tick_gameplay(10000)
assert(owner.hud_health_level==48 and owner.hud_weapon_level==40)
`, { modules: [
		{ path: 'ui', source: readFileSync('carts/pietious/ui.lua', 'utf8') },
		{ path: 'constants', source: readFileSync('carts/pietious/constants.lua', 'utf8') },
		{ path: 'cartlib/gx/image', source: 'local image={blit=function() end}; return {resolve=function() return image end}' },
		{ path: 'cartlib/component/custom_visual_component', source: 'return {}' },
		// Capture the authored timelines; rendering and FSM event delivery do
		// not participate in this playback/allocation measurement.
		{ path: 'cartlib/fsm/library', source: 'return {register=function(_,definition) ui_definition=definition end}' },
	] });
	cpu.memory.writeIoU32(IO_SYS_FRAME_MS_Q16, 20 * 0x10000);
	runGuestToHalt(cpu, 25_000_000);
	const closure = (name: string) => asClosure(cpu.getGlobalByKey(cpu.stringPool.find(name)!), cpu.gc);
	const shared = profileWarmGuestKernel(cpu, closure('animate_hud'), 64, 30_000_000);
	const dynamic = profileWarmGuestKernel(cpu, closure('animate_dynamic'), 64, 30_000_000);
	assert.equal(shared.reservations, 0, 'retained bytes alone must not hide construction/collection churn');
	assert.equal(shared.requestedBytes, 0);
	assert.ok(dynamic.reservations > 0, 'the real frame-builder control must allocate its new programs');
	assert.ok(shared.cycles < dynamic.cycles, 'sharing a program must remove actual construction work');
	t.diagnostic(`64 HUD animations: shared ${shared.reservations} reservations / ${shared.requestedBytes} requested bytes / ${shared.cycles} cycles; dynamic frame-builder ${dynamic.reservations} reservations / ${dynamic.requestedBytes} requested bytes / ${dynamic.reservedBytes} physical bytes / ${dynamic.cycles} cycles`);
});
