-- Matcher definitions are admission data. Each definition compiles into one
-- short-circuit guest closure so event dispatch never walks its structure or
-- calls a tree of predicate closures.
local emit<const> = lua_compiler.function_builder

local event_matcher<const> = {}

local always_matches<const> = function()
	return true
end

local list_contains<const> = function(list, value)
	for i = 1, #list do
		if list[i] == value then
			return true
		end
	end
	return false
end

local any_matches<const> = function(list, value)
	if type(value) == 'table' then
		for i = 1, #value do
			if list_contains(list, value[i]) then
				return true
			end
		end
		return false
	end
	return list_contains(list, value)
end

-- Guard the first actual field, not the presence of a (possibly empty)
-- definition table. All the field predicates use the same false exit.
local before_field<const> = function(fn, exits)
	if exits == 0 then
		emit.literal(fn, type)
		emit.argument(fn, 1)
		emit.call(fn, 1, 1)
		emit.equal(fn, 'table')
	end
	return emit.branch(fn, false, exits)
end

local emit_any<const> = function(fn, exits, entries)
	if entries ~= nil then
		for key, list in pairs(entries) do
			exits = before_field(fn, exits)
			emit.literal(fn, any_matches)
			emit.literal(fn, list)
			emit.argument(fn, 1, key)
			emit.call(fn, 2, 1)
		end
	end
	return exits
end

local emit_matcher
emit_matcher = function(fn, matcher)
	if not matcher then
		emit.literal(fn, true)
		return
	end
	local exits = 0
	local equals<const> = matcher.equals
	if equals ~= nil then
		for key, value in pairs(equals) do
			exits = before_field(fn, exits)
			emit.argument(fn, 1, key)
			emit.equal(fn, value)
		end
	end
	exits = emit_any(fn, exits, matcher.any_of)
	exits = emit_any(fn, exits, matcher['in'])
	local tags<const> = matcher.has_tag
	if tags ~= nil and #tags > 0 then
		exits = before_field(fn, exits)
		emit.argument(fn, 1, 'tags')
		for i = 1, #tags do
			exits = emit.branch(fn, false, exits)
			emit.literal(fn, list_contains)
			emit.argument(fn, 1, 'tags')
			emit.literal(fn, tags[i])
			emit.call(fn, 2, 1)
		end
	end

	local has_value = exits ~= 0
	local all<const> = matcher['and']
	if all ~= nil then
		for i = 1, #all do
			if has_value then exits = emit.branch(fn, false, exits) end
			emit_matcher(fn, all[i])
			has_value = true
		end
	end
	local excluded<const> = matcher['not']
	if excluded then
		if has_value then exits = emit.branch(fn, false, exits) end
		emit_matcher(fn, excluded)
		emit.negate(fn)
		has_value = true
	end
	local any<const> = matcher['or']
	if any ~= nil and #any > 0 then
		if has_value then exits = emit.branch(fn, false, exits) end
		local matched = 0
		emit_matcher(fn, any[1])
		for i = 2, #any do
			matched = emit.branch(fn, true, matched)
			emit_matcher(fn, any[i])
		end
		emit.join(fn, matched)
	elseif not has_value then
		emit.literal(fn, true)
	end
	emit.join(fn, exits)
end

event_matcher.emit = emit_matcher

function event_matcher.compile(matcher)
	if not matcher then return always_matches end
	local fn<const> = emit.new(1, '[event_matcher]')
	emit_matcher(fn, matcher)
	return emit.finish(fn)
end

return event_matcher
