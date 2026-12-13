local clear_map<const> = require('cartlib/util/clear_map')
local tags<const> = {}

-- Multiplicity matters when two active regions grant the same tag.
local adjust
adjust = function(machine, def, delta)
	local list<const> = def.tags
	if list then
		local refs<const> = machine._active_state_tag_refs
		for i = 1, #list do
			local tag<const> = list[i]
			local count<const> = (refs[tag] or 0) + delta
			if count == 0 then refs[tag] = nil else refs[tag] = count end
		end
	end
	if def.state_count == 0 then return end
	local child<const> = def.states[machine[def.slot].current_id]
	if child then adjust(machine, child, delta) end
	for i = 1, def.concurrent_state_count do adjust(machine, def.concurrent_states[i], delta) end
end
tags.adjust = adjust

function tags.bind(self)
	if self._active_state_tag_refs then
		clear_map(self._active_state_tag_refs)
	else
		self._active_state_tag_refs = {}
		self._applied_state_tags = {}
		self._tag_sync_scratch = {}
	end
	adjust(self, self.definition, 1)
	tags.sync(self)
end

-- matches_tag_derivation_rule: evaluate a single derivation rule against the
-- current set of active tags.  all → every listed tag must be present.
-- none → no listed tag may be present.  any → at least one listed tag must
-- be present (returns false if none match, even when all/none pass).
local matches_tag_derivation_rule<const> = function(rule, tags)
	local all<const> = rule.all
	if all then
		for i = 1, #all do
			if not tags[all[i]] then
				return false
			end
		end
	end
	local none<const> = rule.none
	if none then
		for i = 1, #none do
			if tags[none[i]] then
				return false
			end
		end
	end
	local any<const> = rule.any
	if any then
		for i = 1, #any do
			if tags[any[i]] then
				return true
			end
		end
		return false
	end
	return true
end

-- collect_derived_state_tags: evaluate tag derivation rules against currently
-- active tags.  Uses a fixed-point loop to resolve chains (derived tags that
-- reference other derived tags).
local collect_derived_state_tags<const> = function(root, out)
	local derivations<const> = root.definition.tag_derivations
	if derivations == nil then
		return
	end
	local unresolved = #derivations
	while unresolved > 0 do
		local changed
		for i = 1, #derivations do
			local rule<const> = derivations[i]
			local derived_tag<const> = rule.derived_tag
			if not out[derived_tag] and matches_tag_derivation_rule(rule, out) then
				out[derived_tag] = true
				unresolved = unresolved - 1
				changed = true
			end
		end
		if not changed then
			break
		end
	end
end

-- Exchange the two sets after applying the diff. The target aggregates
-- contributions from all machines, timelines and explicit cart state.
function tags.sync(root)
	local target<const> = root.target
	local next_tags<const> = root._tag_sync_scratch
	local prev_tags<const> = root._applied_state_tags
	clear_map(next_tags)
	for tag in pairs(root._active_state_tag_refs) do next_tags[tag] = true end
	collect_derived_state_tags(root, next_tags)
	for tag in pairs(prev_tags) do
		if not next_tags[tag] then target:_release_tag(tag) end
	end
	for tag in pairs(next_tags) do
		if not prev_tags[tag] then target:_retain_tag(tag) end
	end
	root._applied_state_tags = next_tags
	root._tag_sync_scratch = prev_tags
end

return tags
