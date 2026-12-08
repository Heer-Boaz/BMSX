local table<const> = require('table')
local search<const> = __bmsx_string_search
local byte<const> = __bmsx_string_byte
local sub<const> = __bmsx_string_sub
local select<const> = __bmsx_select
local check_string<const> = __bmsx_checkstring
local check_integer<const> = require('number/parse').checkinteger
local replacement_args<const> = __bmsx_string_replacement
local raise<const> = __bmsx_error
local concat<const> = table.concat
-- find and match are primitives. gmatch and gsub call Lua for each match,
-- so they step a primitive search: (subject, pattern, init, anchored,
-- previous end) gives the match start, its exclusive end, whether every
-- capture closed, and the match's Lua results with false for an unfinished
-- capture.
local pattern<const> = {
	find = __bmsx_string_find,
	match = __bmsx_string_match,
}

-- Like posrelatI: the gap just past the last byte can still match.
local start_position<const> = function(arg, length)
	if arg == nil then return 1 end
	local i<const> = check_integer(arg)
	if i > 0 then return i end
	if i == 0 or i < -length then return 1 end
	return length + i + 1
end

function pattern.gmatch(subject, needle, init)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local start<const> = start_position(init, #s)
	local last_end
	local emit<const> = function(first, last, complete, ...)
		if not first then return end
		last_end = last
		if not complete then raise('unfinished capture') end
		return ...
	end
	return function()
		-- A leading caret is literal here. Only accept a match ending at
		-- a new byte boundary, even after a nonempty match.
		return emit(search(s, p, last_end or start, false, last_end))
	end
end

-- %k of one match: %0 is the whole match, and so is %1 of a pattern
-- without captures. A capture is a string, a position or false.
local capture<const> = function(s, first, last, k, ...)
	if k == 0 then return sub(s, first, last - 1) end
	if k > select('#', ...) then raise('invalid capture index') end
	local value<const> = (select(k, ...))
	if not value then raise('unfinished capture') end
	return value
end

-- Append literal spans and requested captures straight to the call's
-- output; no intermediate replacement string or global tostring lookup.
local append_template<const> = function(out, repl, s, first, last, ...)
	local literal = 1
	local i = 1
	while i <= #repl do
		if byte(repl, i) == 37 then
			if literal < i then out[#out + 1] = sub(repl, literal, i - 1) end
			i = i + 1
			local token<const> = byte(repl, i)
			if token == 37 then out[#out + 1] = '%'
			elseif token and token >= 48 and token <= 57 then
				out[#out + 1] = capture(s, first, last, token - 48, ...)
			else raise('invalid % in replacement string') end
			literal = i + 1
		end
		i = i + 1
	end
	if literal == 1 then out[#out + 1] = repl
	elseif literal <= #repl then out[#out + 1] = sub(repl, literal) end
end

-- One gsub match: copy the bytes before it and append its replacement.
-- Returns the match end (nil without a match), the output and the copy position.
local replace<const> = function(out, copy_from, s, template, lookup, replacement, first, last, complete, ...)
	if not first then return nil, out, copy_from end
	local mapped
	if lookup then
		mapped = lookup[capture(s, first, last, 1, ...)]
	elseif not template then
		if not complete then raise('unfinished capture') end
		mapped = replacement(...)
	end
	if template or mapped then
		if not out then out = {} end
		if copy_from < first then out[#out + 1] = sub(s, copy_from, first - 1) end
		if template then append_template(out, template, s, first, last, ...)
		else out[#out + 1] = check_string(mapped) end
		copy_from = last
	end
	return last, out, copy_from
end

function pattern.gsub(subject, needle, replacement, n)
	local s<const>, p<const> = check_string(subject), check_string(needle)
	local limit<const> = n == nil and #s + 1 or check_integer(n)
	-- The primitive admits the actual tag once, not the public type name.
	-- A function needs neither a text template nor a lookup table.
	local template<const>, lookup<const> = replacement_args(replacement)
	if limit <= 0 then return s, 0 end
	local anchored<const> = byte(p, 1) == 94
	local out, last_end
	local copy_from, matches = 1, 0
	while matches < limit do
		local last
		last, out, copy_from = replace(out, copy_from, s, template, lookup, replacement,
			search(s, p, last_end or 1, anchored, last_end))
		if not last then break end
		last_end = last
		matches = matches + 1
		if anchored then break end
	end
	if not out then return s, matches end
	if copy_from <= #s then out[#out + 1] = sub(s, copy_from) end
	return concat(out), matches
end

return pattern
