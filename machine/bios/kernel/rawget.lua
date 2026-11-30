local lookup<const> = require('kernel/table_read')
local canonical_key<const> = require('kernel/table_grow').internal.canonical_key
local types<const> = require('kernel/value_type')
local fault<const> = require('kernel/fault_control')

return function(target, key)
	if blua32.argument_count() < 2 or blua32.tag(target) ~= types.table_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return nil
	end
	local kw<const>, kt<const>, reason<const> = canonical_key(blua32.payload(key), blua32.tag(key))
	if reason ~= nil then return nil end
	local word<const>, tag<const> = lookup.read_own(blua32.payload(target), kt, kw)
	if tag == types.nil_tag then return nil end
	local cell<const>: *value = lookup.result_pair(word, tag)
	return *cell
end
