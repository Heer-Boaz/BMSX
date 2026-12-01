module<const, unsafe>

local format<const> = require('kernel/managed_record_layout')
local layout<const> = require('kernel/gc_runtime_layout')
local policy<const> = require('kernel/heap_admission')
local roots<const> = require('kernel/gc_root_inputs')
local collector<const> = require('kernel/gc_step')
local control<const> = require('kernel/gc_control')
local allocator<const> = require('kernel/dlmalloc_record')
local barrier_owner<const> = require('kernel/gc_barrier')
local requests<const> = require('kernel/heap_control_ids')
local fault<const> = require('kernel/fault_control')
local resident<const> = require('kernel/runtime_code')
local invalid_argument<const> = 10
local out_of_memory<const> = 9

-- Descriptor identity is immutable; length is evaluated once by the caller.
-- Validate every size before admission or multiplication, so a failed reserve
-- never publishes a private object. The returned address is not a root yet.
local reserve<const> = function(type_id: addr, length: u32): (addr, i32) effects(alloc, unsafe)
	local bits<const> = word(type_id)
	local raw<const> = u32.bits(bits & word(0x3fffffff))
	local system<const> = (bits & word(0xc0000000)) == word(0) and raw > u32(0)
		and raw <= u32(0x01000000) - sizeof(managed_type_descriptor)
	local cartridge<const> = (bits & word(0x40000000)) ~= word(0) and raw >= u32(0x10000000)
		and raw <= u32(0x30000000) - sizeof(managed_type_descriptor)
	if (bits & word(7)) ~= word(0) or not (system or cartridge or resident.contains_metadata(type_id, sizeof(managed_type_descriptor))) then
		blua32.fault(fault.raised, invalid_argument)
		return addr(0), 0
	end
	local descriptor<const>: *managed_type_descriptor = type_id
	local body_bytes = i32(descriptor.body_bytes)
	if descriptor.kind == format.array_descriptor then
		local stride<const> = i32(descriptor.stride)
		if body_bytes ~= format.header_bytes then
			blua32.fault(fault.raised, invalid_argument)
			return addr(0), 0
		end
		if length > u32(0x7fffffff) or (stride ~= 0 and length > u32((0x400000 - format.header_bytes) // stride)) then
			blua32.fault(fault.raised, out_of_memory)
			return addr(0), 0
		end
		body_bytes = (format.header_bytes + i32(length) * stride + 7) & ~7
	elseif descriptor.kind == format.closure_descriptor then
		if length ~= descriptor.field_count or body_bytes < 24 or (body_bytes & 7) ~= 0 then
			blua32.fault(fault.raised, invalid_argument)
			return addr(0), 0
		end
	elseif (descriptor.kind ~= format.record_descriptor and descriptor.kind ~= format.cell_descriptor)
		or length ~= u32(0) or body_bytes < format.header_bytes or (body_bytes & 7) ~= 0 then
		blua32.fault(fault.raised, invalid_argument)
		return addr(0), 0
	end
	local management<const> = layout.management_offset
	local state<const> = management + layout.arena_offset
	local occupied<const> = management + layout.occupied_offset
	local source_cycles = cop0.event_cycles
	local published = 0
	local recovery = 0
	local debt<const> = policy.allocation_debt(state, body_bytes)
	local admitted = debt >= 0
	if debt < 0 and body_bytes > policy.heap_capacity(state) then
		blua32.fault(fault.raised, out_of_memory)
		return addr(0), 0
	end
	if debt > 0 and source_cycles >= policy.internal.work_word_cycles then
		local pressure<const> = policy.logical_assist_pressure(state, body_bytes)
		local allowance<const> = policy.limit_assist_allowance(policy.logical_assist_allowance(debt, pressure), source_cycles)
		roots.publish(management)
		published = 1
		local work<const> = collector.assist(management, allowance, 0, 0, true)
		source_cycles = policy.spend_assist_allowance(source_cycles, work)
		policy.credit_logical_assist(state, body_bytes, debt, pressure, work)
	end
	if admitted then
		local allowance<const> = policy.reservation_assist_allowance(state, body_bytes + allocator.internal.object_prefix, source_cycles)
		if allowance >= 0 then
			if published == 0 then
				roots.publish(management)
				published = 1
			end
			collector.assist(management, allowance, 0, 0, true)
		end
	end
	while recovery >= 0 do
		if admitted then
			local offset<const> = allocator.bmsx_dlmalloc_reserve_record(state, body_bytes, 1, 0, 0, body_bytes, 0, 0, occupied)
			if offset ~= 0 then return addr(layout.ram_base) + offset, published end
		end
		recovery = policy.begin_allocation_recovery(state, recovery)
		if recovery < 0 then break end
		if published == 0 then
			roots.publish(management)
			published = 1
		end
		local _<const> = blua32.svc_resumable(requests.collect_allocation_epoch, 0)
		admitted = policy.logical_fits(state, body_bytes) ~= 0
	end
	if published ~= 0 then collector.finish_result(management, 0, 0, true) end
	blua32.fault(fault.raised, out_of_memory)
	return addr(0), 0
end

-- The caller has completed every fixed payload store. This prefix is a leaf
-- with no inspection, allocation, fault or safepoint before full publication.
local publish<const> = function(address: addr, type_id: addr, length: u32, roots_published: i32): addr effects(write_heap, trap, unsafe)
	local management<const> = layout.management_offset
	local gc<const> = management + layout.control_offset
	local white<const>: *u8 = layout.ram_base + gc + control.internal.white_offset
	local object<const>: *managed_record_header = address
	local descriptor<const>: *managed_type_descriptor = type_id
	local kind = format.record_kind
	if descriptor.kind == format.array_descriptor then kind = format.array_kind
	elseif descriptor.kind == format.closure_descriptor then kind = format.closure_kind end
	object.header = u32(kind) | ((*white & u32(1)) << 8)
	object.gray = 0
	object.type_id = type_id
	object.length = length
	control.publish_object(gc, address)
	if roots_published ~= 0 then collector.finish_result(management, kind, address, true) end
	return address
end

-- The compiler selects static edge kinds; Value fields supply their real tag.
local barrier<const> = function(owner: addr, edge_kind: u32, value_word: word, value_tag: word): () effects(write_heap, trap, unsafe)
	if value_word == word(0) then return end
	local tag = i32(edge_kind)
	if edge_kind == format.value_edge then tag = i32.bits(value_tag)
	elseif edge_kind == format.callable_edge then
		if (value_word & word(1)) ~= word(0) then return end
		tag = format.closure_kind
	end
	local management<const> = layout.management_offset
	barrier_owner.write_object_value(management + layout.control_offset, management + layout.arena_offset,
		management + layout.metadata_offset, owner, tag, value_word, 1)
end

return { reserve = reserve, publish = publish, barrier = barrier }
