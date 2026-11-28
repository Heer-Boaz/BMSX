local string<const> = require('string/base')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')

local pattern<const> = require('string/pattern')
string.find = pattern.find
string.match = pattern.match
string.gsub = pattern.gsub
string.gmatch = pattern.gmatch



local format<const> = require('string/format')
string.format = format.format

local pack<const> = require('string/pack')
string.pack = pack.pack
string.packsize = pack.packsize
string.unpack = pack.unpack

-- Boot installs the String method table before enabling cartridge IRQs.
local root<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
root.string_index_word = blua32.payload(string)
root.string_index_tag = tags.table_tag
cop0.string_index_table = root.string_index_word

return string
