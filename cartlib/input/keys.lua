-- cartlib/input/keys.lua
-- Command-character admission into the ICU's USB HID usage-page-0x07
-- representation.

local key<const> = {}

key.alphanumeric_first_usage = 4
key.alphanumeric_last_usage = 39
key.enter_usage = 40

local alphanumeric_usage_by_byte<const> = {}
for usage = 4, 29 do
	alphanumeric_usage_by_byte[usage + 61] = usage
	alphanumeric_usage_by_byte[usage + 93] = usage
end
for usage = 30, 38 do
	alphanumeric_usage_by_byte[usage + 19] = usage
end
alphanumeric_usage_by_byte[48] = 39
key.alphanumeric_usage_by_byte = alphanumeric_usage_by_byte

return key
