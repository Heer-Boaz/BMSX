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

local emit_receiver<const> = function(code, misses, receiver, value, record, kind, tmp, index, scalar_tag)
	if scalar_tag ~= nil then bytecode.emit_integer(code, kind, scalar_tag)
	else bytecode.emit_abc(code, isa.op_mov, kind, value, isa.move_tag) end
	bytecode.emit_abc(code, isa.op_mov, record, receiver, isa.move_payload)
	if scalar_tag == nil then
		bytecode.emit_integer(code, tmp, types.float_tag)
		bytecode.emit_abc(code, isa.op_lt, 0, tmp, kind)
		local scalar<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_displaced_word(code, isa.op_load_mem_d, index, record, offsetof(table_creation_header.kind))
		bytecode.emit_integer(code, tmp, black_header_mask)
		bytecode.emit_abc(code, isa.op_band, index, index, tmp)
		bytecode.emit_abc(code, isa.op_eq, 0, index, tmp)
		local not_black<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		-- Match gc_barrier.has_edge: ROM code and builtin identities do not
		-- refer to collector storage, even when the receiver is black.
		bytecode.emit_integer(code, tmp, types.thread_tag)
		bytecode.emit_abc(code, isa.op_lt, 1, tmp, kind)
		local immediate<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_integer(code, tmp, types.builtin_tag)
		branch_if(code, misses, isa.op_eq, 0, kind, tmp)
		bytecode.patch_branch(code, immediate, #code - immediate)
		bytecode.patch_branch(code, not_black, #code - not_black)
		bytecode.patch_branch(code, scalar, #code - scalar)
	end

end

local update_length<const> = function(code, record, key, index, kind, tmp, words, scalar_tag)
	-- Insertion at the frontier advances the hint; deleting the frontier
	-- retracts it. Other overwrites leave it unchanged.
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, tmp, record, offsetof(table_creation_header.length))
	local erase, finish
	if scalar_tag == nil then
		bytecode.emit_integer(code, words, 0)
		bytecode.emit_abc(code, isa.op_eq, 1, kind, words)
		erase = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	end
	if scalar_tag ~= types.nil_tag then
		bytecode.emit_abc(code, isa.op_eq, 1, tmp, index)
		bytecode.emit_displaced_word(code, isa.op_store_mem_d, key, record, offsetof(table_creation_header.length))
	end
	if scalar_tag == nil or scalar_tag == types.nil_tag then
		if erase ~= nil then
			finish = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, erase, #code - erase)
		end
		bytecode.emit_abc(code, isa.op_eq, 1, tmp, key)
		bytecode.emit_displaced_word(code, isa.op_store_mem_d, index, record, offsetof(table_creation_header.length))
		if finish ~= nil then bytecode.patch_branch(code, finish, #code - finish) end
	end
end

local array<const> = function(code, misses, key, value, scratch, fresh, scalar_tag)
	local record<const>, tmp<const>, kind<const> = scratch, scratch + 1, scratch + 2
	local capacity<const>, index<const>, words<const> = scratch + 3, scratch + 4, scratch + 5
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, capacity, record, offsetof(table_creation_header.array_capacity))
	bytecode.emit_abc(code, isa.op_lt, 1, capacity, key)
	local outside<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_integer(code, tmp, 1)
	bytecode.emit_abc(code, isa.op_sub, index, key, tmp)
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, words, record, offsetof(table_creation_header.array_storage))
	bytecode.emit_integer(code, tmp, 4)
	bytecode.emit_abc(code, isa.op_mul, capacity, capacity, tmp)
	bytecode.emit_abc(code, isa.op_add, capacity, capacity, words)
	bytecode.emit_abc(code, isa.op_add, capacity, capacity, index)
	bytecode.emit_abc(code, isa.op_mul, tmp, index, tmp)
	bytecode.emit_abc(code, isa.op_add, words, words, tmp)
	if not fresh then
		local zero<const> = scratch + 6
		bytecode.emit_integer(code, zero, 0)
		bytecode.emit_abc(code, isa.op_load_mem, tmp, capacity, isa.memory_u8)
		bytecode.emit_abc(code, isa.op_eq, 0, tmp, zero)
		local live<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_displaced_word(code, isa.op_load_mem_d, tmp, record, offsetof(table_creation_header.metatable))
		branch_if(code, misses, isa.op_eq, 0, tmp, zero)
		bytecode.patch_branch(code, live, #code - live)
	end
	-- On a live slot tmp still holds its old tag; on an admitted hole
	-- the null metatable in tmp is also the original nil tag.
	local erase_only<const> = scalar_tag == types.nil_tag
	local payload<const> = erase_only and kind or scalar_tag == types.integer_tag and value or (fresh and tmp or scratch + 6)
	if not erase_only and scalar_tag ~= types.integer_tag then bytecode.emit_abc(code, isa.op_mov, payload, value, isa.move_payload) end
	bytecode.emit_abc(code, isa.op_store_mem, payload, words, isa.memory_word)
	if not fresh then bytecode.emit_abc(code, isa.op_eq, 0, tmp, kind) end
	bytecode.emit_abc(code, isa.op_store_mem, kind, capacity, isa.memory_u8)
	update_length(code, record, key, index, kind, tmp, words, scalar_tag)
	return bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0), outside
end

-- A home hit falls through; only a key mismatch visits the collision links.
-- A retained key is not sufficient: the value tag must be live.
local field<const> = function(code, misses, proved_absent, receiver, key, value, scratch, scalar_tag, newindex, newindex_register, hash_register, key_tag, sampled_hash)
	local words<const>, tmp<const>, kind<const> = scratch, scratch + 1, scratch + 2
	local capacity<const>, home<const>, tags<const>, key_word<const> = scratch + 3, scratch + 4, scratch + 5, scratch + 6
	local may_erase<const> = scalar_tag == nil or scalar_tag == types.nil_tag
	local absent<const> = may_erase and {} or misses
	local exhausted<const> = proved_absent and scalar_tag == nil and {} or proved_absent or absent
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, capacity, words, offsetof(table_creation_header.hash_capacity))
	bytecode.emit_integer(code, tmp, 0)
	branch_if(code, exhausted, isa.op_eq, 1, capacity, tmp)
	bytecode.emit_displaced_word(code, isa.op_load_mem_d, words, words, offsetof(table_creation_header.hash_storage))
	bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_payload)
	if hash_register == nil and not sampled_hash then
		bytecode.emit_integer(code, tmp, 3)
		bytecode.emit_abc(code, isa.op_shr, home, key_word, tmp)
	end
	bytecode.emit_integer(code, tmp, 1)
	local remaining<const> = scratch + 7
	bytecode.emit_abc(code, isa.op_sub, remaining, capacity, tmp)
	bytecode.emit_abc(code, isa.op_band, home, hash_register or home, remaining)
	local probe<const> = #code
	bytecode.emit_integer(code, tmp, 4)
	bytecode.emit_abc(code, isa.op_mul, tmp, home, tmp)
	bytecode.emit_abc(code, isa.op_add, tmp, words, tmp)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tmp, isa.memory_word)
	bytecode.emit_abc(code, isa.op_eq, 0, tmp, key_word)
	local payload_mismatch<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_integer(code, tmp, 8)
	bytecode.emit_abc(code, isa.op_mul, tags, capacity, tmp)
	bytecode.emit_abc(code, isa.op_add, tags, tags, words)
	bytecode.emit_abc(code, isa.op_add, tags, tags, home)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tags, isa.memory_u8)
	if sampled_hash then bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_tag)
	else bytecode.emit_integer(code, key_word, key_tag or types.string_tag) end
	bytecode.emit_abc(code, isa.op_eq, 0, tmp, key_word)
	local tag_mismatch<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_abc(code, isa.op_add, tags, tags, capacity)
	bytecode.emit_abc(code, isa.op_load_mem, tmp, tags, isa.memory_u8)
	bytecode.emit_integer(code, key_word, types.dead_key_tag)
	branch_if(code, absent, isa.op_eq, 1, tmp, key_word)
	bytecode.emit_integer(code, key_word, types.nil_tag)
	branch_if(code, absent, isa.op_eq, 1, tmp, key_word)
	local erase, hit
	local erase_only<const> = scalar_tag == types.nil_tag
	if may_erase and not erase_only then
		bytecode.emit_abc(code, isa.op_eq, 1, kind, key_word)
		erase = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	end
	if not erase_only then
		bytecode.emit_abc(code, isa.op_add, home, home, capacity)
		bytecode.emit_integer(code, key_word, 4)
		bytecode.emit_abc(code, isa.op_mul, home, home, key_word)
		bytecode.emit_abc(code, isa.op_add, words, words, home)
		local payload<const> = scalar_tag == types.integer_tag and value or key_word
		if scalar_tag ~= types.integer_tag then bytecode.emit_abc(code, isa.op_mov, payload, value, isa.move_payload) end
		bytecode.emit_abc(code, isa.op_store_mem, payload, words, isa.memory_word)
		bytecode.emit_abc(code, isa.op_eq, 0, tmp, kind)
		bytecode.emit_abc(code, isa.op_store_mem, kind, tags, isa.memory_u8)
		hit = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	end
	if may_erase then
		if erase ~= nil then bytecode.patch_branch(code, erase, #code - erase) end
		bytecode.emit_integer(code, tmp, 64)
		bytecode.emit_abc(code, isa.op_le, 1, capacity, tmp)
		local small<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.emit_integer(code, key_word, 128)
		bytecode.emit_integer(code, tmp, 11)
		bytecode.emit_abc(code, isa.op_le, 0, capacity, key_word)
		bytecode.emit_integer(code, tmp, 14)
		bytecode.emit_abc(code, isa.op_mul, tmp, capacity, tmp)
		bytecode.emit_abc(code, isa.op_add, tmp, words, tmp)
		bytecode.emit_abc(code, isa.op_load_mem, key_word, tmp, isa.memory_word)
		bytecode.emit_integer(code, remaining, 1)
		bytecode.emit_abc(code, isa.op_sub, key_word, key_word, remaining)
		bytecode.emit_abc(code, isa.op_store_mem, key_word, tmp, isa.memory_word)
		bytecode.patch_branch(code, small, #code - small)
		local retire = nil
		if sampled_hash then
			bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_tag)
			bytecode.emit_integer(code, tmp, types.table_tag)
			bytecode.emit_abc(code, isa.op_le, 1, tmp, key_word)
			retire = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		end
		local clear<const> = #code
		bytecode.emit_abc(code, isa.op_add, home, home, capacity)
		bytecode.emit_integer(code, tmp, 4)
		bytecode.emit_abc(code, isa.op_mul, home, home, tmp)
		bytecode.emit_abc(code, isa.op_add, words, words, home)
		bytecode.emit_abc(code, isa.op_store_mem, kind, words, isa.memory_word)
		bytecode.emit_abc(code, isa.op_store_mem, kind, tags, isa.memory_u8)
		if newindex or newindex_register ~= nil then
			local ordinary = nil
			if newindex_register ~= nil then
				bytecode.emit_abc(code, isa.op_eq, 0, key, newindex_register)
				ordinary = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			end
			bytecode.emit_abc(code, isa.op_mov, tmp, receiver, isa.move_payload)
			bytecode.emit_integer(code, key_word, 2) -- new-index absence byte
			bytecode.emit_abc(code, isa.op_add, tmp, tmp, key_word)
			bytecode.emit_integer(code, key_word, 1)
			bytecode.emit_abc(code, isa.op_store_mem, key_word, tmp, isa.memory_u8)
			if ordinary ~= nil then bytecode.patch_branch(code, ordinary, #code - ordinary) end
		end
		local done<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		if erase_only then hit = done else bytecode.patch_branch(code, done, hit - 1 - done) end
		if retire ~= nil then
			bytecode.patch_branch(code, retire, #code - retire)
			for n = 1, 2 do
				local immutable<const> = n == 1 and types.builtin_tag or types.code_tag
				bytecode.emit_integer(code, tmp, immutable)
				bytecode.emit_abc(code, isa.op_eq, 1, key_word, tmp)
				local ordinary<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
				bytecode.patch_branch(code, ordinary, clear - ordinary)
			end
			-- Retain identity for next(t, deletedKey), not a live reference.
			bytecode.emit_integer(code, tmp, 4)
			bytecode.emit_abc(code, isa.op_mul, remaining, home, tmp)
			bytecode.emit_abc(code, isa.op_add, remaining, words, remaining)
			bytecode.emit_abc(code, isa.op_store_mem, key_word, remaining, isa.memory_word)
			bytecode.emit_abc(code, isa.op_sub, remaining, tags, capacity)
			bytecode.emit_abc(code, isa.op_store_mem, kind, remaining, isa.memory_u8)
			bytecode.emit_abc(code, isa.op_add, home, home, capacity)
			bytecode.emit_abc(code, isa.op_mul, home, home, tmp)
			bytecode.emit_abc(code, isa.op_add, words, words, home)
			bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_payload)
			bytecode.emit_abc(code, isa.op_store_mem, key_word, words, isa.memory_word)
			bytecode.emit_integer(code, tmp, types.dead_key_tag)
			bytecode.emit_abc(code, isa.op_store_mem, tmp, tags, isa.memory_u8)
			local retired<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, retired, hit - 1 - retired)
		end
	end
	bytecode.patch_branch(code, payload_mismatch, #code - payload_mismatch)
	bytecode.patch_branch(code, tag_mismatch, #code - tag_mismatch)
	bytecode.emit_integer(code, tmp, 0)
	branch_if(code, exhausted, isa.op_eq, 1, remaining, tmp)
	bytecode.emit_integer(code, tmp, 1)
	bytecode.emit_abc(code, isa.op_sub, remaining, remaining, tmp)
	bytecode.emit_integer(code, tmp, 10)
	bytecode.emit_abc(code, isa.op_mul, tags, capacity, tmp)
	bytecode.emit_abc(code, isa.op_add, tags, tags, words)
	bytecode.emit_integer(code, tmp, 128)
	bytecode.emit_abc(code, isa.op_le, 0, capacity, tmp)
	local wide<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.emit_abc(code, isa.op_add, tags, tags, home)
	bytecode.emit_abc(code, isa.op_load_mem, home, tags, isa.memory_u8)
	branch_if(code, exhausted, isa.op_le, 1, tmp, home)
	local next_slot<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.patch_branch(code, wide, #code - wide)
	bytecode.emit_integer(code, tmp, 4)
	bytecode.emit_abc(code, isa.op_mul, home, home, tmp)
	bytecode.emit_abc(code, isa.op_add, tags, tags, home)
	bytecode.emit_abc(code, isa.op_load_mem, home, tags, isa.memory_word)
	bytecode.emit_integer(code, tmp, 0)
	branch_if(code, exhausted, isa.op_lt, 1, home, tmp)
	bytecode.patch_branch(code, next_slot, #code - next_slot)
	bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_payload)
	local again<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
	bytecode.patch_branch(code, again, probe - again)
	if may_erase then
		-- An absent key needs neither insertion nor accounting for a nil RHS.
		-- Metatable and barrier exits bypass this decision.
		if proved_absent and scalar_tag == nil then
			for i = 1, #exhausted do bytecode.patch_branch(code, exhausted[i], #code - exhausted[i]) end
			bytecode.emit_integer(code, tmp, types.nil_tag)
			branch_if(code, proved_absent, isa.op_eq, 0, kind, tmp)
		end
		for i = 1, #absent do bytecode.patch_branch(code, absent[i], #code - absent[i]) end
		if not erase_only then
			bytecode.emit_integer(code, tmp, types.nil_tag)
			branch_if(code, misses, isa.op_eq, 0, kind, tmp)
		end
		if sampled_hash then
			-- A Float probe can prove presence, not absence: an integral
			-- Float can name an Integer slot, and NaN needs the error path.
			bytecode.emit_abc(code, isa.op_mov, key_word, key, isa.move_tag)
			bytecode.emit_integer(code, tmp, types.float_tag)
			branch_if(code, misses, isa.op_eq, 1, key_word, tmp)
		end
		bytecode.emit_abc(code, isa.op_mov, words, receiver, isa.move_payload)
		bytecode.emit_displaced_word(code, isa.op_load_mem_d, tmp, words, offsetof(table_creation_header.metatable))
		bytecode.emit_integer(code, key_word, 0)
		branch_if(code, misses, isa.op_eq, 0, tmp, key_word)
		local finish<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		bytecode.patch_branch(code, finish, hit - 1 - finish)
	end
	return hit
end
return function(code, receiver, key, value, scratch, array_path, field_path, dynamic_key, scalar_tag, fresh, newindex, newindex_register, hash_register, key_tag, false_hash, true_hash, multiplier, builtin_multiplier)
	local misses<const> = {}
	local record<const>, tmp<const>, kind<const>, zero<const> = scratch, scratch + 1, scratch + 2, scratch + 4
	if not fresh then
		bytecode.emit_abc(code, isa.op_mov, record, receiver, isa.move_tag)
		bytecode.emit_integer(code, tmp, types.table_tag)
		branch_if(code, misses, isa.op_eq, 0, record, tmp)
	end
	emit_receiver(code, misses, receiver, value, record, kind, tmp, zero, scalar_tag)
	local proved_absent
	local array_hit, field_hit, non_integer, hash_integer, outside, integer_ready
	if dynamic_key and field_path then
		bytecode.emit_abc(code, isa.op_mov, scratch + 8, key, 0)
		key = scratch + 8
	end
	if array_path then
		if dynamic_key then
			local tag<const> = scratch + 3
			bytecode.emit_abc(code, isa.op_mov, tag, key, isa.move_tag)
			bytecode.emit_integer(code, tmp, types.integer_tag)
			if field_path then
				bytecode.emit_abc(code, isa.op_eq, 0, tag, tmp)
				non_integer = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			else
				branch_if(code, misses, isa.op_eq, 0, tag, tmp)
			end
			integer_ready = #code
			bytecode.emit_integer(code, zero, 0)
			if field_path then
				bytecode.emit_abc(code, isa.op_le, 1, key, zero)
				hash_integer = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			else branch_if(code, misses, isa.op_le, 1, key, zero) end
		end
		array_hit, outside = array(code, misses, key, value, scratch, fresh, scalar_tag)
	end
	if field_path then
		if non_integer ~= nil then
			bytecode.patch_branch(code, non_integer, #code - non_integer)
			bytecode.emit_integer(code, tmp, types.string_tag)
			local tag<const>, home<const> = scratch + 3, scratch + 4
			bytecode.emit_abc(code, isa.op_eq, 0, tag, tmp)
			local not_string<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.emit_abc(code, isa.op_mov, home, key, isa.move_payload)
			bytecode.emit_integer(code, tmp, 3)
			bytecode.emit_abc(code, isa.op_shr, home, home, tmp)
			local ready<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, not_string, #code - not_string)
			bytecode.emit_integer(code, tmp, types.float_tag)
			bytecode.emit_abc(code, isa.op_eq, 0, tag, tmp)
			local not_float<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			local raw_float<const> = {}
			bytecode.emit_integer(code, home, 1)
			bytecode.emit_integer(code, tmp, 31)
			bytecode.emit_abc(code, isa.op_shl, tmp, home, tmp)
			branch_if(code, raw_float, isa.op_lt, 1, key, tmp)
			bytecode.emit_abc(code, isa.op_unm, tag, key, 0)
			branch_if(code, raw_float, isa.op_le, 1, tag, tmp)
			bytecode.emit_abc(code, isa.op_mod, tag, key, home)
			bytecode.emit_integer(code, tmp, 0)
			branch_if(code, raw_float, isa.op_eq, 0, tag, tmp)
			bytecode.emit_abc(code, isa.op_bor, key, key, tmp)
			local integer_edge<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, integer_edge, integer_ready - integer_edge)
			bytecode.patch_branch(code, not_float, #code - not_float)
			bytecode.emit_integer(code, tmp, types.code_tag)
			bytecode.emit_abc(code, isa.op_eq, 1, tag, tmp)
			local hash_code<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.emit_integer(code, tmp, types.false_tag)
			branch_if(code, misses, isa.op_lt, 1, tag, tmp)
			bytecode.emit_integer(code, tmp, types.true_tag)
			bytecode.emit_abc(code, isa.op_lt, 1, tmp, tag)
			local not_boolean<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.emit_abc(code, isa.op_mov, home, false_hash, 0)
			bytecode.emit_abc(code, isa.op_eq, 1, tag, tmp)
			bytecode.emit_abc(code, isa.op_mov, home, true_hash, 0)
			local boolean_ready<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, not_boolean, #code - not_boolean)
			bytecode.emit_integer(code, tmp, types.builtin_tag)
			bytecode.emit_abc(code, isa.op_eq, 0, tag, tmp)
			local object<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.emit_abc(code, isa.op_mov, home, key, isa.move_payload)
			bytecode.emit_integer(code, tmp, 1)
			bytecode.emit_abc(code, isa.op_add, home, home, tmp)
			bytecode.emit_abc(code, isa.op_mul, home, home, builtin_multiplier)
			local builtin_ready<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
			bytecode.patch_branch(code, object, #code - object)
			bytecode.emit_integer(code, tmp, types.thread_tag)
			branch_if(code, misses, isa.op_lt, 1, tmp, tag)
			bytecode.patch_branch(code, outside, #code - outside)
			bytecode.patch_branch(code, hash_integer, #code - hash_integer)
			for i = 1, #raw_float do bytecode.patch_branch(code, raw_float[i], #code - raw_float[i]) end
			bytecode.patch_branch(code, hash_code, #code - hash_code)
			local payload<const> = scratch + 5
			bytecode.emit_abc(code, isa.op_mov, payload, key, isa.move_payload)
			bytecode.emit_integer(code, tmp, 14)
			bytecode.emit_abc(code, isa.op_shl, home, payload, tmp)
			bytecode.emit_integer(code, tmp, 18)
			bytecode.emit_abc(code, isa.op_shr, tag, payload, tmp)
			bytecode.emit_abc(code, isa.op_bor, home, home, tag)
			bytecode.emit_abc(code, isa.op_bxor, home, home, payload)
			bytecode.emit_abc(code, isa.op_mul, home, home, multiplier)
			bytecode.emit_integer(code, tmp, 13)
			bytecode.emit_abc(code, isa.op_shr, tag, home, tmp)
			bytecode.emit_abc(code, isa.op_bxor, home, home, tag)
			bytecode.patch_branch(code, builtin_ready, #code - builtin_ready)
			bytecode.patch_branch(code, boolean_ready, #code - boolean_ready)
			bytecode.patch_branch(code, ready, #code - ready)
		end
		if outside ~= nil and not dynamic_key then bytecode.patch_branch(code, outside, #code - outside) end
		if not dynamic_key and scalar_tag ~= types.nil_tag then proved_absent = {} end
		field_hit = field(code, misses, proved_absent, receiver, key, value, scratch, scalar_tag, newindex, newindex_register, hash_register, key_tag, non_integer ~= nil)
		if outside ~= nil then
			-- Only positive integer keys participate in length accounting.
			bytecode.patch_branch(code, field_hit, #code - field_hit)
			if dynamic_key then
				bytecode.emit_abc(code, isa.op_mov, tmp, key, isa.move_tag)
				bytecode.emit_integer(code, zero, types.integer_tag)
				bytecode.emit_abc(code, isa.op_eq, 0, tmp, zero)
				local other<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
				bytecode.patch_branch(code, other, array_hit - 1 - other)
				bytecode.emit_integer(code, zero, 0)
				bytecode.emit_abc(code, isa.op_le, 1, key, zero)
				local nonpositive<const> = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
				bytecode.patch_branch(code, nonpositive, array_hit - 1 - nonpositive)
			end
			bytecode.emit_abc(code, isa.op_mov, record, receiver, isa.move_payload)
			bytecode.emit_integer(code, zero, 1)
			bytecode.emit_abc(code, isa.op_sub, zero, key, zero)
			update_length(code, record, key, zero, kind, tmp, scratch + 5, scalar_tag)
			field_hit = bytecode.emit_signed_abx(code, isa.op_jmp, 0, 0)
		end
	end
	if outside ~= nil and not field_path then bytecode.patch_branch(code, outside, #code - outside) end
	for i = 1, #misses do bytecode.patch_branch(code, misses[i], #code - misses[i]) end
	return array_hit, field_hit, proved_absent
end
