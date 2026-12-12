module<const>
local stringify<const> = require('base/tostring')
local string<const> = require('string/base')
local table<const> = require('table')
local parse<const> = require('number/parse')
local string_argument<const> = __bmsx_checkstring
local as_string<const> = __bmsx_asstring
local select_arg<const> = __bmsx_select
local scalar_literal<const> = __bmsx_scalar_literal
local byte<const> = string.byte
local char<const> = string.char
local sub<const> = string.sub
local rep<const> = string.rep
local concat<const> = table.concat
local float_digits<const> = require('number/format')

local ascii_percent<const> = 37
local ascii_zero<const> = 48
local ascii_nine<const> = 57
local ascii_upper_a<const> = 65
local ascii_lower_a<const> = 97

-- Width and precision in Lua formats have at most two decimal digits.
local field<const> = function(format, index)
	local first<const> = byte(format, index)
	if first == nil or first < ascii_zero or first > ascii_nine then return nil, index end
	local second<const> = byte(format, index + 1)
	if second == nil or second < ascii_zero or second > ascii_nine then return first - ascii_zero, index + 1 end
	return (first - ascii_zero) * 10 + second - ascii_zero, index + 2
end

local pad_left<const> = function(value, width, code)
	local length<const> = #value
	if length >= width then
		return value
	end
	return rep(char(code), width - length) .. value
end

local apply_padding<const> = function(content, sign, prefix, width, left_align, zero_pad)
	local total<const> = #sign + #prefix + #content
	if width ~= nil and total < width then
		local padding<const> = width - total
		if left_align then
			return sign .. prefix .. content .. rep(' ', padding)
		end
		if zero_pad then
			return sign .. prefix .. rep('0', padding) .. content
		end
		return rep(' ', padding) .. sign .. prefix .. content
	end
	return sign .. prefix .. content
end

local sign_prefix<const> = function(negative, plus, space)
	if negative then
		return '-'
	end
	if plus then
		return '+'
	end
	if space then
		return ' '
	end
	return ''
end

local base_digit<const> = function(value, uppercase)
	if value < 10 then
		return char(ascii_zero + value)
	end
	if uppercase then
		return char(ascii_upper_a + value - 10)
	end
	return char(ascii_lower_a + value - 10)
end

local unsigned_to_base<const> = function(value, base, uppercase)
	if value == 0 then return '0' end
	local out = ''
	if base ~= 10 then
		local shift<const> = base == 8 and 3 or 4
		repeat
			out = base_digit(value & (base - 1), uppercase) .. out
			value = value >> shift
		until value == 0
		return out
	end
	if value < 0 then
		-- Unsigned division of one raw word; the quotient then fits an Integer.
		local half<const> = value >> 1
		local half_quotient<const> = half // base
		local digit = (half - half_quotient * base) * 2 + (value & 1)
		value = half_quotient * 2
		if digit >= base then digit = digit - base; value = value + 1 end
		out = base_digit(digit, uppercase)
	end
	while value > 0 do
		local quotient<const> = value // base
		out = base_digit(value - quotient * base, uppercase) .. out
		value = quotient
	end
	return out
end

local quoted<const> = function(value)
	local raw<const> = as_string(value)
	if raw == nil then return scalar_literal(value) end
	local parts<const> = { '"' }
	local first = 1
	for i = 1, #raw do
		local code<const> = byte(raw, i)
		if code < 32 or code == 127 or code == 92 or code == 34 then
			if first < i then parts[#parts + 1] = sub(raw, first, i - 1) end
			if code == 10 or code == 92 or code == 34 then
				parts[#parts + 1] = '\\' .. char(code)
			else
				local digit<const> = byte(raw, i + 1)
				local escape = '' .. code
				if digit ~= nil and digit >= ascii_zero and digit <= ascii_nine then
					escape = pad_left(escape, 3, ascii_zero)
				end
				parts[#parts + 1] = '\\' .. escape
			end
			first = i + 1
		end
	end
	if first <= #raw then parts[#parts + 1] = sub(raw, first) end
	parts[#parts + 1] = '"'
	return concat(parts)
end

local format<const> = function(template, ...)
	local format<const> = string_argument(template)
	local arg_count<const> = select_arg('#', ...)
	local argument_index = 0
	local length<const> = #format
	local output<const> = {}
	local index = 1
	while index <= length do
		local code<const> = byte(format, index)
		if code ~= ascii_percent then
			local first<const> = index
			repeat index = index + 1 until index > length or byte(format, index) == ascii_percent
			output[#output + 1] = sub(format, first, index - 1)
		else
			if index == length then
				error('string.format incomplete format specifier.')
			end
			if byte(format, index + 1) == ascii_percent then
				output[#output + 1] = '%'
				index = index + 2
			else
				local cursor = index + 1
				local left_align = false
				local plus = false
				local space = false
				local zero_pad = false
				local alternate = false
				while cursor <= length do
					local flag<const> = byte(format, cursor)
					if flag == 45 then
						left_align = true
					elseif flag == 43 then
						plus = true
					elseif flag == 32 then
						space = true
					elseif flag == ascii_zero then
						zero_pad = true
					elseif flag == 35 then
						alternate = true
					else
						break
					end
					cursor = cursor + 1
				end

				local width
				width, cursor = field(format, cursor)
				local precision = nil
				if byte(format, cursor) == 46 then
					precision, cursor = field(format, cursor + 1)
					if precision == nil then precision = 0 end
				end
				if cursor > length then
					error('string.format incomplete format specifier.')
				end

				local specifier<const> = byte(format, cursor)
				argument_index = argument_index + 1
				if argument_index > arg_count then error('string.format: missing value') end
				local value<const> = select_arg(argument_index, ...)
				local formatted
				if specifier == 115 then
					formatted = stringify(value)
					if plus or space or zero_pad or alternate then error('invalid string format') end
					if cursor ~= index + 1 then
						for i = 1, #formatted do
							if byte(formatted, i) == 0 then error('string contains zeros') end
						end
					end
					if precision ~= nil then
						formatted = sub(formatted, 1, precision)
					end
					output[#output + 1] = apply_padding(formatted, '', '', width, left_align, false)
				elseif specifier == 99 then
					if plus or space or zero_pad or alternate or precision ~= nil then error('invalid character format') end
					formatted = char(parse.checkinteger(value) & 255)
					output[#output + 1] = apply_padding(formatted, '', '', width, left_align, false)
				elseif specifier == 100 or specifier == 105 or specifier == 117 or specifier == 111 or specifier == 120 or specifier == 88 then
					local unsigned<const> = specifier == 117 or specifier == 111 or specifier == 120 or specifier == 88
					if (unsigned and (plus or space)) or (alternate and (not unsigned or specifier == 117)) then
						error('invalid integer format')
					end
					local integer<const> = parse.checkinteger(value)
					local negative<const> = not unsigned and integer < 0
					local sign = ''
					if specifier == 100 or specifier == 105 then
						sign = sign_prefix(negative, plus, space)
					end
					local magnitude<const> = negative and -integer or integer
					local base = 10
					if specifier == 111 then
						base = 8
					elseif specifier == 120 or specifier == 88 then
						base = 16
					end
					local digits = unsigned_to_base(magnitude, base, specifier == 88)
					if precision ~= nil then
						if #digits < precision then
							digits = rep('0', precision - #digits) .. digits
						end
						if precision == 0 and magnitude == 0 then
							digits = ''
						end
					end
					local prefix = ''
					if alternate then
						if (specifier == 120 or specifier == 88) and magnitude ~= 0 then
							prefix = specifier == 120 and '0x' or '0X'
						elseif specifier == 111 then
							if #digits == 0 then
								digits = '0'
							elseif byte(digits, 1) ~= ascii_zero then
								digits = '0' .. digits
							end
						end
					end
					output[#output + 1] = apply_padding(digits, sign, prefix, width, left_align, zero_pad and precision == nil)
				elseif specifier == 102 or specifier == 101 or specifier == 69 or specifier == 103 or specifier == 71 then
					local text_arg<const> = as_string(value)
					local number = value
					if text_arg ~= nil then number = parse.number(text_arg) end
					local text<const>, negative<const>, nonfinite<const> = float_digits(number, specifier, precision, alternate)
					output[#output + 1] = apply_padding(text, sign_prefix(negative, plus, space), '', width, left_align, zero_pad and not nonfinite)
				elseif specifier == 113 then
					if cursor ~= index + 1 then error('%q cannot have modifiers') end
					output[#output + 1] = quoted(value)
				else
					error('string.format unsupported format specifier \'%' .. char(specifier) .. '\'.')
				end
				index = cursor + 1
			end
		end
	end
	return concat(output)
end

return {
	format = format,
}
