module<const>

-- Source basis: 027fe97a6495926028a4cea6ef8cd15af8f5d191.
-- C/H: gc_heap.cpp/.h; T/L: gc_heap.ts and lua_heap.ts.
-- Work is collector policy credit. CPU cycles belong to the instructions
-- that execute these functions, not to the returned work count.
local layout<const> = require('kernel/gc_runtime_layout') -- C:1026,1261-1262,1270 T:1319
local gc<const> = require('kernel/gc_control') -- C:1019,1229,1241-1244 T:956,1111
local admission<const> = require('kernel/heap_admission') -- C:1257
local mark<const> = require('kernel/gc_mark_quantum') -- C:1093-1158
local atomic<const> = require('kernel/gc_atomic_quantum') -- C:705-714,1241
local sweep<const> = require('kernel/gc_sweep_quantum') -- C:1019-1042 T:973-986
local root_inputs<const> = require('kernel/gc_root_inputs')
local requests<const> = require('kernel/heap_control_ids')
local operands<const> = require('kernel/gc_operand_roots')
local atomic_phase<const> = 3 -- H:20
local step_words<const> = 4096 -- H:18 L:16 C:1229

struct mark_quantum_context
	work: u32 -- C:1272
	limit: u32 -- C:1264
end

local finish_atomic<const> = function(management, scope, account_quanta) -- C:689-712
	local control<const> = management + layout.control_offset -- C:1270
	local scoped = scope -- C:697; 0 means the invocation has no explicit operand roots
	local work = 0 -- C:696
	repeat -- C:698
		local chunk<const> = atomic.atomic_work(management, step_words, scoped) -- C:699,711
		if account_quanta then gc.account_epoch_work(control, chunk) end -- C:712; scheduled maintenance publishes each source quantum
		work = work + chunk -- C:699
		scoped = scope ~= 0 and mark.internal.remark_stage(control) <= atomic.internal.weak_visits and scope or 0 -- C:700 H:157,214
	until gc.internal.phase(control) ~= atomic_phase -- C:701
	if not account_quanta then gc.account_epoch_work(control, work) end -- C:702; stopped Direct and scoped passes publish once
	return work -- C:702,712
end

local step<const> = function(management, limit, growing_thread, compact_threads, scope, heap_only) -- C:1006-1010,1229,1241-1242
	local control<const> = management + layout.control_offset -- C:1270
	local current<const> = gc.internal.phase(control) -- C:1008,1019,1093,1108
	if current == atomic_phase then -- C:1008,1241
		if scope ~= 0 then -- C:1007-1008; explicit operand roots use the synchronous source pass
			local work<const> = finish_atomic(management, scope, false) -- C:689-702,1008
			return work, false -- C:702,1008
		end
		local work<const> = atomic.atomic_work(management, limit, 0) -- C:712,1241
		local accounted<const> = gc.account_epoch_work(control, work) -- C:713
		return accounted, false -- C:713
	end
	if current > atomic_phase then -- C:1019-1042
		local work<const> = sweep.sweep_quantum(management, limit, growing_thread, compact_threads) -- C:1027-1042,1166-1176
		return work, false -- C:1045
	end
	local arena<const> = management + layout.arena_offset -- C:1257
	local trace<const>: *mark_quantum_context = layout.ram_base + management + layout.trace_context_offset -- C:1261-1262
	local head<const>: *root_head_input = layout.ram_base + management + layout.remark_head_offset -- C:1276; diagnostic String owner
	local capacity<const> = admission.heap_capacity(arena) -- C:1257
	trace.limit = limit -- C:1264
	local work<const>, stack_pending<const> = mark.mark_quantum(control, arena, management + layout.metadata_offset, management + layout.remark_head_offset,
		management + layout.root_banks_offset, management + layout.trace_context_offset, head.mode, capacity, scope, heap_only) -- C:1093-1158,1250-1258
	return work, stack_pending -- C:1045
end

local finish_epoch<const> = function(management, limit, growing_thread, compact_threads, scope) -- C:1225-1229,911,918
	local work = 0 -- C:911,915-918
	repeat -- C:1229
		work = work + step(management, limit, growing_thread, compact_threads, scope) -- C:1229; keep work, not the former synthetic charge
	until not gc.internal.active(management + layout.control_offset) -- C:1229
	return work -- C:911; unsigned difference between the final and initial epoch counters
end

-- An allocation must not issue a new object while an earlier final pass
-- is already clearing weak entries. Keep the original assist credit,
-- then drain the partially executed pass before reserving storage.
local assist<const> = function(management, limit, growing_thread, scope, mutator)
	local control<const> = management + layout.control_offset
	local finalizing<const> = gc.internal.phase(control) == atomic_phase
	if mutator and finalizing then
		return (blua32.svc_resumable(requests.finish_allocation_mark, scope, limit))
	end
	local started<const> = scope == 0 and finalizing
	local work<const>, stack_pending<const> = step(management, limit, growing_thread, 0, scope, mutator)
	if stack_pending then
		-- Heap marking stopped at a thread without consuming the grant.
		-- Continue the remainder at this allocation's software safe point.
		local stopped<const> = blua32.svc_resumable(requests.finish_allocation_mark, scope, limit - work)
		return work + stopped
	end
	if started and gc.internal.phase(control) == atomic_phase then finish_atomic(management, 0, false) end
	return work
end

-- A scoped mutator assist carries its operation roots into the stopped scan.
local scoped_mutator_step<const> = function(management, limit, scope)
	if gc.internal.phase(management + layout.control_offset) == atomic_phase then
		return (blua32.svc_resumable(requests.finish_allocation_mark, scope))
	end
	return (assist(management, limit, 0, scope, true))
end

-- Do not include final-mark work in the earlier assist's allowance. The
-- mutating operation settles it after committing its writes, while the
-- roots are still borrowed and before returning to the stopped program.
local finish_operation<const> = function(management, scope, mutator)
	if gc.internal.phase(management + layout.control_offset) == atomic_phase then
		if mutator then
			local _<const> = blua32.svc_resumable(requests.finish_allocation_mark, scope)
		else
			finish_atomic(management, scope, false)
		end
	end
	root_inputs.release_string_work(management)
end

-- A newly issued Value is not yet in the caller's receiving window.
-- Publish that single temporary root through the existing operand scope.
local finish_result<const> = function(management, tag, word, mutator)
	if gc.internal.phase(management + layout.control_offset) == atomic_phase then
		local scope<const> = word ~= 0 and operands.single_value_scope(management, tag, word) or 0
		if mutator then
			local _<const> = blua32.svc_resumable(requests.finish_allocation_mark, scope)
		else
			finish_atomic(management, scope, false)
		end
	end
	root_inputs.release_string_work(management)
end

return {
	step = step, finish_atomic = finish_atomic, finish_epoch = finish_epoch, step_words = step_words,
	assist = assist, scoped_mutator_step = scoped_mutator_step, finish_operation = finish_operation, finish_result = finish_result,
}
