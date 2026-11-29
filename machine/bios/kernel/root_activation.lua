module<const>

-- Source basis: 81ad6e973c36256da0c4a3052551be75988cee2f.
-- C/T: direct entry; F: Function format; S/Q: Frame control.
-- E/P: call window extent; I/J/N: Thread; V: packed Values.
-- Boot software publishes a complete bank while it still executes in the
-- reset context. The caller owns Thread creation and backing admission.
struct system_entry_record
	code: addr -- F:31
	code_size: u32 -- F:32
	formals: u32 -- F:33
	maximum: u32 -- F:34
	flags: u32 -- F:35
	captures: addr -- F:36
	capture_count: u32 -- F:37
	reserved: u32 -- F:38
end

struct initial_frame
	fn: addr -- S:118
	call_site: addr -- S:119
	open_head: addr -- S:120
	register_base: u32 -- S:121
	flags: u32 -- S:122
	pc: addr -- S:123
	_reserved: u32[4]
	top: u32 -- S:128
	_reserved_after_top: u32
	stack_base: u32 -- S:130
	stack_capacity: u32 -- S:131
end

struct activation_thread
	before_status: u32[2] -- I:22
	status: u32 -- I:22
	before_stack_top: u32[2] -- I:22
	stack_top: u32 -- I:22
	stack_block: addr -- I:22
	stack_capacity: u32 -- I:22
	before_depth: u32[6] -- I:23
	frame_depth: u32 -- I:24
	_before_frames: u32 -- I:24
	frame_block: addr -- I:24
end

local running<const> = 1 -- I:27 C:137 T:484

local publish_system_root<const> = function(address, fn) -- C:1893-1912 T:2224-2241; backing was admitted by the caller
	local body<const>: *system_entry_record = fn -- C:1893 F:29-38
	local code<const> = body.code
	local capacity = body.maximum
	if capacity == 0 then capacity = 1 end
	local thread<const>: *activation_thread = address -- I:21-24 C:1903-1910
	thread.status = running -- I:27 C:137 T:484
	local frame<const>: *initial_frame = thread.frame_block -- S:117 C:1904
	frame.fn = fn -- S:118 Q:64 C:1905 T:2234
	frame.call_site = code -- S:119 Q:65 C:1905 T:2234
	frame.open_head = 0 -- S:120 Q:66
	frame.register_base = 0
	frame.flags = 0 -- S:122 Q:57-58,68-70 C:1905 T:2234; System bank, no result placement or exception
	frame.pc = code -- S:123 Q:71 C:1905 T:2234
	frame.top = 0
	frame.stack_base = 0 -- S:130 Q:78 C:1906 T:2235
	frame.stack_capacity = capacity -- S:131 Q:79 C:1906 T:2235
	thread.stack_top = capacity -- C:1909 T:2238 N:29 P:52
	thread.frame_depth = 1 -- C:1910 T:2239 J:227-235 N:15-21
end

return { publish_system_root = publish_system_root }
