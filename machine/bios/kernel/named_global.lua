module<const>

local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local read_name<const> = require('kernel/global_bank').read_name
local assign<const> = require('kernel/set_global').assign_name
local ordinary_bank<const> = layout.ram_base + layout.management_offset + layout.ordinary_global_bank_offset

local read<const> = function(key, kind)
	if kind ~= tags.string_tag then
		blua32.fault(fault.raised, fault.invalid_argument)
		return 0, tags.nil_tag
	end
	local payload<const>, tag<const> = read_name(ordinary_bank, key)
	return payload, tag
end

local write<const> = function(key, key_tag, payload, tag)
	local reason<const> = assign(key, key_tag, payload, tag)
	if reason ~= nil then blua32.fault(fault.raised, reason) end
end

return { read = read, write = write }
