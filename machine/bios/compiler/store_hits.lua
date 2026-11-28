local bytecode<const> = require('compiler/bytecode')
local isa<const> = require('bmsx/blua32')
local black_header_mask<const> = require('kernel/gc_barrier').internal.black_header_mask
local types<const> = require('kernel/value_type')

-- Callers keep receiver/key/value below scratch. All branches precede the
-- writes; the ordinary assignment path gets its original operands unchanged.
local branch_if<const> = function(code, misses, op, expected, a, b)
	bytecode.emit_abc(code, op, expected, a, b)
	misses[#misses + 1] = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
end

local emit_receiver<const> = function(code, misses, receiver, value, record, kind, tmp, index, scalar_value)
	bytecode.emit_abc(code, isa.op_mov, kind, value, isa.move_tag)
	bytecode.emit_abc(code, isa.op_mov, record, receiver, isa.move_payload)
	if not scalar_value then
		bytecode.emit_integer(code, tmp, types.float_tag)
		bytecode.emit_abc(code, isa.op_lt, 0, tmp, kind)
		local scalar<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_displaced_word(code, isa.op_load_mem_d, index, record, offsetof(table_creation_header.kind))
		bytecode.emit_integer(code, tmp, black_header_mask)
		bytecode.emit_abc(code, isa.op_band, index, index, tmp)
		branch_if(code, misses, isa.op_eq, 1, index, tmp)
		bytecode.patch_branch(code, scalar, #code - scalar)
	end
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, tmp, record, offsetof(table_creation_header.metatable))
	-- A null RAM pointer is integer zero, not a false Lua value.
	bytecode.emit_integer(code, index, 0)
	branch_if(code, misses, isa.op_eq, 0, tmp, index)
end

local array<const> = function(code, receiver, key, value, scratch, fixed_index, scalar_value)
	local record<const>, tmp<const>, kind<const> = scratch, scratch + 1, scratch + 2
	local capacity<const>, index<const>, words<const> = scratch + 3, scratch + 4, scratch + 5
	local misses<const> = {}
	bytecode.emit_abc(code, isa.op_mov, record, receiver, isa.move_tag)
	bytecode.emit_integer(code, tmp, types.table_tag)
	branch_if(code, misses, isa.op_eq, 0, record, tmp)
	if not fixed_index then
		bytecode.emit_abc(code, isa.op_mov, index, key, isa.move_tag)
		bytecode.emit_integer(code, tmp, types.integer_tag)
		branch_if(code, misses, isa.op_eq, 0, index, tmp)
		bytecode.emit_integer(code, tmp, 0)
		branch_if(code, misses, isa.op_le, 1, key, tmp)
	end
	emit_receiver(code, misses, receiver, value, record, kind, tmp, index, scalar_value)
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, capacity, record, offsetof(table_creation_header.array_capacity))
	branch_if(code, misses, isa.op_lt, 1, capacity, key)
	bytecode.emit_integer(code, tmp, 1)
	bytecode.emit_abc(code, isa.op_sub, index, key, tmp)
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, words, record, offsetof(table_creation_header.array_storage))
	bytecode.emit_integer(code, tmp, 4)
	bytecode.emit_abc(code, isa.op_mul, capacity, capacity, tmp)
	bytecode.emit_abc(code, isa.op_add, capacity, capacity, words)
	bytecode.emit_abc(code, isa.op_add, capacity, capacity, index)
	bytecode.emit_abc(code, isa.op_mul, tmp, index, tmp)
	bytecode.emit_abc(code, isa.op_add, words, words, tmp)
	bytecode.emit_abc(code, isa.op_mov, tmp, value, isa.move_payload)
	bytecode.emit_abc(code, isa.op_store_mem, tmp, words, isa.memory_word)
	bytecode.emit_abc(code, isa.op_store_mem, kind, capacity, isa.memory_u8)
	-- Insertion at the frontier advances the hint; deleting the frontier
	-- retracts it. Other overwrites leave it unchanged.
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, tmp, record, offsetof(table_creation_header.length))
	bytecode.emit_integer(code, words, 0)
	bytecode.emit_abc(code, isa.op_eq, 1, kind, words)
	local erase<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_abc(code, isa.op_eq, 1, tmp, index)
	bytecode.emit_displaced_word(code, isa.op_store_mem_d, key, record, offsetof(table_creation_header.length))
	local finish<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.patch_branch(code, erase, #code - erase)
	bytecode.emit_abc(code, isa.op_eq, 1, tmp, key)
	bytecode.emit_displaced_word(code, isa.op_store_mem_d, index, record, offsetof(table_creation_header.length))
	bytecode.patch_branch(code, finish, #code - finish)
	local hit<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	for i = 1, #misses do bytecode.patch_branch(code, misses[i], #code - misses[i]) end
	return hit
end

-- A complete String identity match at its home slot needs no chain walk.
-- A retained key is not sufficient: the value tag must be live.
local field<const> = function(code, receiver, key, value, scratch, scalar_value)
	local words<const>, tmp<const>, kind<const> = scratch, scratch + 1, scratch + 2
	local capacity<const>, home<const>, tags<const>, key_word<const> = scratch + 3, scratch + 4, scratch + 5, scratch + 6
	local misses<const> = {}
	bytecode.emit_abc(code, isa.op_mov, words, receiver, isa.move_tag)
	bytecode.emit_integer(code, tmp, types.table_tag)
	branch_if(code, misses, isa.op_eq, 0, words, tmp)
	emit_receiver(code, misses, receiver, value, words, kind, tmp, home, scalar_value)
	if not scalar_value then branch_if(code, misses, isa.op_eq, 1, kind, home) end -- home holds zero
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, capacity, words, offsetof(table_creation_header.hash_capacity))
	branch_if(code, misses, isa.op_eq, 1, capacity, home)
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, words, words, offsetof(table_creation_header.hash_storage))
	bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_payload)
	bytecode.emit_integer(code, tmp, 3)
	bytecode.emit_abc(code, isa.op_shr, home, key_word, tmp)
	bytecode.emit_integer(code, tmp, 1)
	bytecode.emit_abc(code, isa.op_sub, tmp, capacity, tmp)
	bytecode.emit_abc(code, isa.op_band, home, home, tmp)
	bytecode.emit_integer(code, tmp, 4)
	bytecode.emit_abc(code, isa.op_mul, tmp, home, tmp)
	bytecode.emit_abc(code, isa.op_add, tmp, words, tmp)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tmp, isa.memory_word)
	branch_if(code, misses, isa.op_eq, 0, tmp, key_word)
	bytecode.emit_integer(code, tmp, 8)
	bytecode.emit_abc(code, isa.op_mul, tags, capacity, tmp)
	bytecode.emit_abc(code, isa.op_add, tags, tags, words)
	bytecode.emit_abc(code, isa.op_add, tags, tags, home)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tags, isa.memory_u8)
	bytecode.emit_integer(code, key_word, types.string_tag)
	branch_if(code, misses, isa.op_eq, 0, tmp, key_word)
	bytecode.emit_abc(code, isa.op_add, tags, tags, capacity)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tags, isa.memory_u8)
	bytecode.emit_integer(code, key_word, types.nil_tag)
	branch_if(code, misses, isa.op_eq, 1, tmp, key_word)
	bytecode.emit_integer(code, key_word, types.dead_key_tag)
	branch_if(code, misses, isa.op_eq, 1, tmp, key_word)
	bytecode.emit_abc(code, isa.op_add, home, home, capacity)
	bytecode.emit_integer(code, key_word, 4)
	bytecode.emit_abc(code, isa.op_mul, home, home, key_word)
	bytecode.emit_abc(code, isa.op_add, words, words, home)
	bytecode.emit_abc(code, isa.op_mov, key_word, value, isa.move_payload)
	bytecode.emit_abc(code, isa.op_store_mem, key_word, words, isa.memory_word)
	bytecode.emit_abc(code, isa.op_eq, 0, tmp, kind)
	bytecode.emit_abc(code, isa.op_store_mem, kind, tags, isa.memory_u8)
	local hit<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	for i = 1, #misses do bytecode.patch_branch(code, misses[i], #code - misses[i]) end
	return hit
end
return { array = array, field = field }
