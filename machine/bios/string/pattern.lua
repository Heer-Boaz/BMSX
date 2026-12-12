module<const>
local table<const> = require('table')
local matcher<const> = require('string/pattern_match')
local search<const> = matcher.search
local capture<const> = matcher.capture
local results<const> = matcher.results
local byte<const> = __bmsx_string_byte
local sub<const> = __bmsx_string_sub
local check_string<const> = __bmsx_checkstring
local check_integer<const> = require('number/parse').checkinteger
local replacement_args<const> = __bmsx_string_replacement
local raise<const> = __bmsx_error
local concat<const> = table.concat
local pattern<const> = {}

-- Like posrelatI: the gap just past the last byte can still match.
local start_position<const> = function(arg, length)
	if arg == nil then return 1 end
	local i<const> = check_integer(arg)
	if i > 0 then return i end
	if i == 0 or i < -length then return 1 end
	return length + i + 1
end

local magic<const> = { [94]=true,[36]=true,[42]=true,[43]=true,[63]=true,
	[46]=true,[40]=true,[91]=true,[37]=true,[45]=true } -- ^$*+?.([%-
local has_pattern<const> = function(p)
	for i = 1, #p do
		if magic[byte(p, i)] then return true end
	end
	return false
end

local plain_find<const> = function(s, p, first)
	local n<const> = #p
	if n == 0 then return first, first - 1 end
	local head<const> = byte(p, 1)
	for at = first, #s - n + 1 do
		if byte(s, at) == head then
			local i = 2
			while i <= n and byte(s, at + i - 1) == byte(p, i) do i = i + 1 end
			if i > n then return at, at + n - 1 end
		end
	end
	return nil
end

function pattern.find(subject, needle, init, plain)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local start<const> = start_position(init, #s)
	if start > #s + 1 then return nil end
	if plain or not has_pattern(p) then return plain_find(s, p, start) end
	local cap<const> = {}
	local first<const>, last<const>, count<const> = search(s, p, start, byte(p, 1) == 94 and 2 or 1, nil, cap)
	if not first then return nil end
	if count == 0 then return first, last - 1 end
	return first, last - 1, results(s, first, last, cap, count, 1)
end

function pattern.match(subject, needle, init)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local start<const> = start_position(init, #s)
	if start > #s + 1 then return nil end
	local cap<const> = {}
	local first<const>, last<const>, count<const> = search(s, p, start, byte(p, 1) == 94 and 2 or 1, nil, cap)
	if not first then return nil end
	return results(s, first, last, cap, count, 1)
end

function pattern.gmatch(subject, needle, init)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local start<const> = start_position(init, #s)
	local cap<const> = {}
	local last_end
	return function()
		-- A leading caret is literal here. Only accept a match ending at
		-- a new byte boundary, even after a nonempty match.
		local first<const>, last<const>, count<const> = search(s, p, last_end or start, 1, last_end, cap)
		if first then
			last_end = last
			return results(s, first, last, cap, count, 1)
		end
	end
end

-- Append literal spans and requested captures straight to the call's
-- output; no intermediate replacement string or global tostring lookup.
local append_template<const> = function(out, repl, s, first, last, cap, count)
	local literal = 1
	local i = 1
	while i <= #repl do
		if byte(repl, i) == 37 then
			if literal < i then out[#out + 1] = sub(repl, literal, i - 1) end
			i = i + 1
			local token<const> = byte(repl, i)
			if token == 37 then out[#out + 1] = '%'
			elseif token and token >= 48 and token <= 57 then
				out[#out + 1] = capture(s, first, last, cap, count, token - 48)
			else raise('invalid % in replacement string') end
			literal = i + 1
		end
		i = i + 1
	end
	if literal == 1 then out[#out + 1] = repl
	elseif literal <= #repl then out[#out + 1] = sub(repl, literal) end
end

function pattern.gsub(subject, needle, replacement, n)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local limit<const> = n == nil and #s + 1 or check_integer(n)
	-- The primitive admits the actual tag once, not the public type name.
	-- A function needs neither a text template nor a lookup table.
	local template<const>, lookup<const> = replacement_args(replacement)
	if limit <= 0 then return s, 0 end
	local pattern_start<const> = byte(p, 1) == 94 and 2 or 1
	local cap<const> = {}
	local out, last_end
	local copy_from, matches = 1, 0
	while matches < limit do
		local first<const>, last<const>, count<const> = search(s, p, last_end or 1, pattern_start, last_end, cap)
		if not first then break end
		last_end = last
		matches = matches + 1
		local mapped
		if lookup then
			mapped = lookup[capture(s, first, last, cap, count, 1)]
		elseif not template then
			mapped = replacement(results(s, first, last, cap, count, 1))
		end
		if template or mapped then
			if not out then out = {} end
			if copy_from < first then out[#out + 1] = sub(s, copy_from, first - 1) end
			if template then append_template(out, template, s, first, last, cap, count)
			else out[#out + 1] = check_string(mapped) end
			copy_from = last
		end
		if pattern_start == 2 then break end
	end
	if not out then return s, matches end
	if copy_from <= #s then out[#out + 1] = sub(s, copy_from) end
	return concat(out), matches
end

return pattern
