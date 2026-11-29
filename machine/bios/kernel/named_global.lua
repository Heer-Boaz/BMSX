module<const>

local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local read_name<const> = require('kernel/global_bank').read_name
local assign<const> = require('kernel/set_global').assign_name
local ordinary_bank<const> = layout.ram_base + layout.management_offset + layout.ordinary_global_bank_offset

local read<const> = function(name)
	if blua32.tag(name) ~= tags.string_tag then
		blua32.fault(fault.raised, fault.invalid_argument)
		return nil
	end
	return read_name(ordinary_bank, blua32.payload(name))
end

local write<const> = function(name, replacement)
	local reason<const> = assign(blua32.payload(name), blua32.tag(name), replacement)
	if reason ~= nil then blua32.fault(fault.raised, reason) end
end

return { read = read, write = write }
