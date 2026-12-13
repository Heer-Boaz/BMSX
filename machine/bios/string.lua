module<const>
-- The string library, and the index of every string value's methods.
local base<const> = require('string/base')
local pattern<const> = require('string/pattern')
local format<const> = require('string/format')
local pack<const> = require('string/pack')

return {
	byte = base.byte,
	char = base.char,
	find = pattern.find,
	format = format.format,
	from_bytes = base.from_bytes,
	gmatch = pattern.gmatch,
	gsub = pattern.gsub,
	len = base.len,
	lower = base.lower,
	match = pattern.match,
	pack = pack.pack,
	packsize = pack.packsize,
	rep = base.rep,
	reverse = base.reverse,
	sub = base.sub,
	unpack = pack.unpack,
	upper = base.upper,
}
