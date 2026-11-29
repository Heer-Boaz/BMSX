module<const>

local layout<const> = require('kernel/gc_runtime_layout')

-- The constant payloads are addresses of canonical System ROM string records.
rodata source_text: string[17] = { -- T:445-448,455-467 C:96,101-112 G:20
	'__index',
	'__newindex',
	'__len',
	'__mode',
	'error in error handling',
	'Attempted to get length of an unsupported value.',
	'Attempted to call a non-function value.',
	'Attempted to index field on a non-table value.',
	'Attempted to assign to a non-table value.',
	'Table index is nil.',
	'Metatable index chain too long.',
	'Attempted to iterate a non-table value.',
	'xpcall error handler must be a function.',
	'Out of memory.',
	'Invalid argument.',
	"invalid key to 'next'",
	'Table index is NaN.',
}

local faults_offset<const> = 0x6c8 -- T:471 C:116 P:105

struct constant_record
	tag: u32 -- F:49
	word: u32 -- F:50
	reserved: u32 -- F:48
end

struct startup_root_head
	pending_string_work: u32 -- P:107
	mode: addr -- T:472 C:117 P:107
	index: addr -- T:473 C:118 P:107
	new_index: addr -- T:473 C:118 P:107
	length: addr -- T:474 C:119 P:107
	error: addr -- T:474 C:119 P:107
	fault_ids: addr -- T:475 C:120 P:107
end

local initialize_diagnostics<const> = function(management, constants)
	local ordinals<const>: *u32 = &source_text[0]
	local table<const>: *constant_record = constants
	local state<const>: *startup_root_head = layout.ram_base + management + layout.remark_head_offset -- T:471 C:116 P:104
	local faults<const>: *u32 = layout.ram_base + management + faults_offset -- T:471 C:116 P:105
	state.mode = table[ordinals[3]].word -- T:448,472 C:117 G:20
	state.index, state.new_index = table[ordinals[0]].word, table[ordinals[1]].word -- T:445-446,473 C:118 G:20
	state.length, state.error = table[ordinals[2]].word, table[ordinals[4]].word -- T:447,455,474 C:96,119 G:20
	state.fault_ids = layout.ram_base + management + faults_offset -- T:475 C:120
	for reason = 0, 12 do -- T:476 C:121 Q:34-46
		local id = 0 -- T:477 C:100 Q:42
		if reason ~= 8 then -- T:477 Q:42
			local slot<const> = reason < 8 and reason + 5 or reason + 4 -- T:456-467 C:101-112; the source list omits ExplicitError
			id = table[ordinals[slot]].word -- T:477 C:122
		end
		faults[reason] = id -- T:478 C:122 Q:34-46
	end
end

return { initialize_diagnostics = initialize_diagnostics }
