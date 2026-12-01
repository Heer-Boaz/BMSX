module<const, unsafe>

-- Stored metadata references are unqualified mapped addresses. Only the live
-- owner identifies a cartridge socket; System and resident RAM keep their own
-- absolute identity. The binding does not materialize or modify image bytes.
local bind<const> = function(owner: addr, pointer: addr): addr effects(trap, unsafe)
	if blua32.word_lt(word(pointer), word(0x10000000)) then return pointer end
	return addr(word(pointer) | (word(owner) & word(0xc0000000)))
end

-- Admission rejects prequalified words instead of accepting an old encoding.
local stored<const> = function(pointer: addr): bool effects(trap)
	return (word(pointer) & word(0xc0000000)) == word(0)
end

return { bind = bind, stored = stored }
