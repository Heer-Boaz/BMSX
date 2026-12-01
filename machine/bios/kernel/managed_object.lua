module<const>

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
local invalid_argument<const> = 10
local out_of_memory<const> = 9

-- Descriptor identity is immutable; length is evaluated once by the caller.
-- Validate every size before admission or multiplication, so a failed reserve
-- never publishes a private object. The returned address is not a root yet.
local reserve<const> = function(type_id, length)
	local raw<const> = type_id & 0x3fffffff
	local system<const> = (type_id & 0xc0000000) == 0 and raw > 0 and raw < 0x08000000
	local cartridge<const> = (type_id & 0x40000000) ~= 0 and raw >= 0x10000000 and raw < 0x18000000
	if (type_id & 7) ~= 0 or not (system or cartridge) or length < 0 then
		blua32.fault(fault.raised, invalid_argument)
		return 0, false
	end
	local descriptor<const>: *managed_type_descriptor = type_id
	local body_bytes = descriptor.body_bytes
	if descriptor.kind == format.array_descriptor then
		local stride<const> = descriptor.stride
		if body_bytes ~= format.header_bytes or stride < 0 then
			blua32.fault(fault.raised, invalid_argument)
			return 0, false
		end
		if stride ~= 0 and length > (0x400000 - format.header_bytes) // stride then
			blua32.fault(fault.raised, out_of_memory)
			return 0, false
		end
		body_bytes = (format.header_bytes + length * stride + 7) & ~7
	elseif descriptor.kind ~= format.record_descriptor or length ~= 0
		or body_bytes < format.header_bytes or (body_bytes & 7) ~= 0 then
		blua32.fault(fault.raised, invalid_argument)
		return 0, false
	end
	local management<const> = layout.management_offset
	local state<const> = management + layout.arena_offset
	local occupied<const> = management + layout.occupied_offset
	local source_cycles = cop0.event_cycles
	local published = false
	local recovery = 0
	local debt<const> = policy.allocation_debt(state, body_bytes)
	local admitted = debt >= 0
	if debt < 0 and body_bytes > policy.heap_capacity(state) then
		blua32.fault(fault.raised, out_of_memory)
		return 0, false
	end
	if debt > 0 and source_cycles >= policy.internal.work_word_cycles then
		local pressure<const> = policy.logical_assist_pressure(state, body_bytes)
		local allowance<const> = policy.limit_assist_allowance(policy.logical_assist_allowance(debt, pressure), source_cycles)
		roots.publish(management)
		published = true
		local work<const> = collector.assist(management, allowance, 0, 0, true)
		source_cycles = policy.spend_assist_allowance(source_cycles, work)
		policy.credit_logical_assist(state, body_bytes, debt, pressure, work)
	end
	if admitted then
		local allowance<const> = policy.reservation_assist_allowance(state, body_bytes + allocator.internal.object_prefix, source_cycles)
		if allowance >= 0 then
			if not published then
				roots.publish(management)
				published = true
			end
			collector.assist(management, allowance, 0, 0, true)
		end
	end
	while recovery >= 0 do
		if admitted then
			local offset<const> = allocator.bmsx_dlmalloc_reserve_record(state, body_bytes, 1, 0, 0, body_bytes, 0, 0, occupied)
			if offset ~= 0 then return layout.ram_base + offset, published end
		end
		recovery = policy.begin_allocation_recovery(state, recovery)
		if recovery < 0 then break end
		if not published then
			roots.publish(management)
			published = true
		end
		local _<const> = blua32.svc_resumable(requests.collect_allocation_epoch, 0)
		admitted = policy.logical_fits(state, body_bytes) ~= 0
	end
	if published then collector.finish_result(management, 0, 0, true) end
	blua32.fault(fault.raised, out_of_memory)
	return 0, false
end

-- The caller has completed every fixed payload store. This prefix is a leaf
-- with no inspection, allocation, fault or safepoint before full publication.
local publish<const> = function(address, type_id, length, roots_published)
	local management<const> = layout.management_offset
	local gc<const> = management + layout.control_offset
	local white<const>: *u8 = layout.ram_base + gc + control.internal.white_offset
	local object<const>: *managed_record_header = address
	local descriptor<const>: *managed_type_descriptor = type_id
	local kind<const> = descriptor.kind == format.array_descriptor and format.array_kind or format.record_kind
	object.header = kind | ((*white & 1) << 8)
	object.gray = 0
	object.type_id = type_id
	object.length = length
	control.publish_object(gc, address)
	if roots_published then collector.finish_result(management, kind, address, true) end
	return address
end

-- The compiler selects static edge kinds; Value fields supply their real tag.
local barrier<const> = function(owner, edge_kind, value_word, value_tag)
	if value_word == 0 then return end
	local tag<const> = edge_kind == format.value_edge and value_tag or edge_kind
	local management<const> = layout.management_offset
	barrier_owner.write_closed_value(management + layout.control_offset, management + layout.arena_offset,
		management + layout.metadata_offset, owner, tag, value_word, 1)
end

return { reserve = reserve, publish = publish, barrier = barrier }
