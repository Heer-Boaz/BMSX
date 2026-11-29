module<const>

local layout<const> = require('kernel/gc_runtime_layout')
local records<const> = require('kernel/allocate_record')
local captured<const> = require('kernel/allocate_captured_closure')
local closure_index<const> = require('kernel/canonical_closure_index')
local capture_count<const> = require('kernel/gc_capture_trace').internal.capture_count
local _capture_layout<const> = require('kernel/closure_capture_create')
local _image_layout<const> = require('kernel/system_image_bind')
local cartridge_rom<const> = require('kernel/string_record').rom_read_address
local tags<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')
local isa<const> = require('bmsx/blua32')
local management<const> = layout.management_offset
local binding_address<const> = layout.ram_base + management + layout.function_binding_offset
local control_count_mask<const> = (1 << 18) - 1
local ram_word_mask<const> = 0x003ffffc
local closure_tag<const> = 7
local latched_prototype<const> = 8
local static_function<const> = isa.function_static_flag
local code_flags<const> = static_function | isa.function_code_flag
local out_of_memory<const> = 9
local invalid_argument<const> = 10
local cartridge_bank<const> = 1 << 3
local second_socket_shift<const> = 4
local ordinary_ram_start<const> = 0x08040000
local system_rom_end<const> = 0x01000000
local cart_rom_start<const> = 0x10000000
local cart_rom_end<const> = 0x30000000
local cart_ram_end<const> = 0x30f00000
local boot_header_bytes<const> = 60
local boot_image_offset<const> = 32
local boot_image_byte_count<const> = 36
local image_magic<const> = 0x32334c42
local function_alignment_mask<const> = 15

bss binding_result: value

-- Sample the Function once before reserving storage. RAM builds retain the
-- sampled entry; an admitted ROM prototype keeps its ordinary image binding.
local bind<const> = function(owner, frame_address, prototype, kind, deadline, local_base, parent)
	local frame<const>: *stopped_frame = frame_address
	if kind ~= tags.integer_tag or (prototype & function_alignment_mask) ~= 0 then
		return 0, invalid_argument
	end
	local record_bytes<const> = sizeof(launch_function_record)
	local issuer<const> = (frame.flags & cartridge_bank) == 0 and -1 or ((frame.flags >> second_socket_shift) & 1)
	local domain = issuer
	local rom, rom_base, ram_end, image, fetch = 0, 0, 0, 0, prototype
	if prototype >= 0 and prototype < system_rom_end then
		domain, rom = -1, 1
	elseif prototype >= cart_rom_start and prototype < cart_rom_end then
		if domain < 0 then
			local select<const>: *word = 0x08010420
			domain = *select & 1
		end
		rom, rom_base = 1, cart_rom_start
	else
		ram_end = cop0.ram_end
		if prototype < ordinary_ram_start or prototype > ram_end - record_bytes then
			return 0, invalid_argument
		end
	end
	if rom ~= 0 then
		-- A raw syscall can name ROM data as well as Functions. Require an
		-- entire directory entry from the image on the issuing bus.
		local rom_bytes<const>: *word = 0x080101f4 + 4 * (domain + 1)
		local extent<const> = *rom_bytes
		if extent < boot_header_bytes or prototype - rom_base > extent - record_bytes then return 0, invalid_argument end
		-- Resolve the issuing socket once. These fixed-size records can
		-- use ordinary mapped loads without changing the data selector.
		local bus_base<const> = cartridge_rom(rom_base | (domain == 1 and 0x80000000 or 0))
		local image_offset<const>: *u32 = bus_base + boot_image_offset
		local image_bytes<const>: *u32 = bus_base + boot_image_byte_count
		local offset<const>, bytes<const> = *image_offset, *image_bytes
		local header_bytes<const> = sizeof(immutable_image_operands)
		if offset < boot_header_bytes or (offset & 3) ~= 0
			or bytes < header_bytes or offset > extent - bytes then
			return 0, invalid_argument
		end
		image = bus_base + offset
		local directory<const>: *immutable_image_operands = image
		if directory.magic ~= image_magic then return 0, invalid_argument end
		local functions<const>, count<const> = directory.functions, directory.function_count
		local relative<const>, entry<const> = functions - (rom_base + offset), prototype - functions
		if (functions & function_alignment_mask) ~= 0 or relative < header_bytes
			or count <= 0 or count > (bytes - relative) // record_bytes
			or entry < 0 or (entry & (record_bytes - 1)) ~= 0 or entry >= count * record_bytes then
			return 0, invalid_argument
		end
		fetch = bus_base + (prototype - rom_base)
	end
	local binding_record<const>: *launch_function_record = fetch
	local code<const> = binding_record.code
	if rom == 0 and (code < ordinary_ram_start or code >= ram_end) then return 0, invalid_argument end
	local formals<const>, stack<const>, flags<const> = binding_record.formals, binding_record.maximum, binding_record.flags
	local descriptors<const>, captures<const> = binding_record.captures, binding_record.capture_count
	local directory<const>: *immutable_image_operands = image
	if rom ~= 0 and captures == 0 and (flags & code_flags) == code_flags
		and (directory.flags & isa.image_mapped_code_flag) == 0 then
		return prototype | (domain == 1 and 0x80000000 or 0), tags.code_tag
	end
	-- A resumed allocation continues with the sampled entry words.
	local canonical<const> = captures == 0 and (flags & static_function) ~= 0
	local offset = 0
	if canonical then
		offset = closure_index.find(management + layout.control_offset, prototype, domain, code, formals, stack, flags, descriptors, captures, rom)
	end
	if offset == 0 then
		if rom ~= 0 and captures == 0 then
			local kind<const> = canonical and records.canonical_closure_kind or records.dynamic_closure_kind
			offset = records.allocate_record(management, kind, prototype, domain, records.direct_mode, deadline)
		else
			local binding<const>: *closure_binding = binding_address
			local binding_flags<const> = (rom == 0 and latched_prototype or 0) | (canonical and closure_index.canonical_flag or 0)
			binding.prototype, binding.domain, binding.binding_flags = prototype, domain, binding_flags
			binding.code, binding.params, binding.stack = code, formals, stack
			binding.flags, binding.descriptors, binding.count = flags, descriptors, captures
			local capture_bus = descriptors
			if issuer >= 0 and descriptors >= cart_rom_start and descriptors < cart_ram_end then
				capture_bus = cartridge_rom(descriptors | (issuer << 31))
			end
			offset = captured.allocate_captured_closure(management, frame, owner, binding_address, capture_bus, deadline, local_base, parent)
		end
	end
	if offset <= 0 then
		return 0, offset == 0 and out_of_memory or ~offset
	end
	return layout.ram_base + offset, closure_tag
end

local construct<const> = function(prototype, local_base, parent)
	local current_thread<const>: *addr = layout.current_thread_address
	local deadline<const> = cop0.event_cycles
	-- The raw call changes the working register basis, not the lexical frame
	-- from which the new Closure selects its cells.
	local owner<const> = *current_thread
	local thread<const>: *stopped_thread = owner
	local depth<const> = thread.frame_depth & control_count_mask
	local frame<const> = layout.ram_base + ((thread.frame_block + (depth - 1) * sizeof(stopped_frame)) & ram_word_mask)
	local payload<const>, tag<const> = bind(owner, frame, blua32.payload(prototype), blua32.tag(prototype), deadline, local_base, blua32.payload(parent))
	local result
	if payload ~= 0 then
		local word<const>: *u32 = binding_result
		local kind<const>: *u8 = binding_result + layout.value_cell_tag_offset
		*word, *kind = payload, tag
		local value<const>: *value = binding_result
		result = *value
	end
	if payload == 0 then blua32.fault(fault.raised, tag, deadline) end
	return result
end

-- Indirect entries carry either a socket-qualified ROM Function or a Closure.
-- For a RAM Function use the entry sampled when the Closure was constructed.
local entry_pc<const> = function(callable)
	local kind<const>, payload<const> = blua32.tag(callable), blua32.payload(callable)
	local address = payload
	if kind == tags.closure_tag then
		local closure<const>: *closure_record = payload
		local header<const> = closure.kind
		local flags<const> = (header >> 16) & 0xff
		if (flags & latched_prototype) ~= 0 then
			local captures<const> = capture_count(payload)
			local tail<const>: *closure_tail = payload + sizeof(closure_record) + 4 * captures
			return tail.code
		end
		local socket<const> = (flags & 3) == 2 and 0x80000000 or 0
		address = closure.prototype | socket
	elseif kind ~= tags.code_tag then
		blua32.fault(fault.raised, fault.call_non_function, cop0.event_cycles)
	end
	local record<const>: *launch_function_record = cartridge_rom(address)
	return record.code
end

return { construct = construct, entry_pc = entry_pc, internal = { bind = bind } }
