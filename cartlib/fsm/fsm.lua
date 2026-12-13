-- fsm.lua
-- Compile a shared state hierarchy and execution layout for carts.
-- Callback identity is (actor, state). Only declared state.data is writable
-- per actor. A stateless callback may receive the same definition for many
-- actors; never put actor state on the definition itself.
--
-- DESIGN PRINCIPLES — FSM authoring rules
--
-- 1. NO CROSS-STATE FLAGS ON SELF.
--    Fields on self persist across state transitions.  A boolean set in one
--    state's entering_state and read in a different state invisibly couples
--    states that should be independent, hides the real control flow, and is a
--    subtle bug waiting to happen.
--    Instead: create two distinct FSM states and navigate to the correct one
--    from the decision point.  Share setup logic in a method on the object.
--
--    WRONG — cross-state boolean flag:
--      state_a = { entering_state = function(self) self.mode_flag = true end }
--      state_b = { entering_state = function(self)
--          if self.mode_flag then ... end  -- invisible cross-state coupling!
--      end }
--    RIGHT — two explicit states, shared helper method:
--      variant_normal   = { entering_state = function(self) self:setup(false) end }
--      variant_extended = { entering_state = function(self) self:setup(true)  end }
--      -- decision state navigates to the right variant:
--      on = { ['result'] = function(self, _s, e)
--          return e.extended and '/variant_extended' or '/variant_normal'
--      end }
--
-- 2. REQUEST / REPLY WITHIN STATES.
--    A state starts an async operation by emitting a request event in
--    entering_state, then waits for the reply purely via on = { ... }.
--    No polling, no pending flag, no sub-state boolean — the FSM state IS
--    the waiting mechanism.
--
--      waiting_for_answer = {
--        entering_state = function(self)
--            self:emit('query.requested')
--        end,
--        on = { ['query.answered'] = function(self, _s, e)
--            return e.success and '/state_success' or '/state_failure'
--        end },
--      }
--
-- 3. SHARED TIMELINE DEFINITIONS.
--    Timeline private to one state: declare inside that state's `timelines`
--    block using a `def` sub-table. The owner's timeline component constructs
--    the runtime — no manual timeline.new() call is needed in cart code.
--
--    Timeline shared by multiple states: declare once in the root-level
--    `timelines` block of the FSM (before `states`) with `autoplay = false`
--    (registration only).  Each state adds only the behaviour config
--    (autoplay, stop_on_exit, on_finished, …) without repeating `def`.
--
--    WRONG — duplicate def copied into every state that uses the timeline:
--      state_a = { timelines = { [id] = { def = { frames = ..., playback_mode = 'once' }, autoplay = true } } }
--      state_b = { timelines = { [id] = { def = { frames = ..., playback_mode = 'once' }, autoplay = true } } }
--    RIGHT — def at FSM root once, behaviour-only config in each state:
--      (root) timelines = { [id] = { def = { frames = ..., playback_mode = 'once' }, autoplay = false } }
--      state_a = { timelines = { [id] = { autoplay = true, stop_on_exit = true } } }
--      state_b = { timelines = { [id] = { autoplay = true, stop_on_exit = true, on_finished = '/other' } } }
--
-- 4. TIMELINE OUTPUTS AND COMPLETION.
--    Sampled output belongs to the timeline definition itself: use `apply` for
--    a frame value or value/sample tracks for bound properties. This runs in
--    the compiled evaluation program without routing every sample through the
--    event emitter and FSM. Use explicit event tracks only for announcements.
--    Declare state transitions on terminal completion as `on_finished` in the
--    state timeline binding. The timeline component invokes that retained
--    binding after its final evaluation and removal from the active set.
--
--    The event-emitter is not part of this transport path. Bind completion
--    directly to the state timeline:
--      timelines = { [my_id] = { ..., on_finished = '/next' } }
--      timelines = { [my_id] = { ..., on_finished = function(self) ... end } }
--
-- 5. SCOPED ACTION EFFECTS.
--    A state's `actioneffects` list retains active effects for exactly that
--    state's lifetime. Periodic effects therefore enter the scheduler once on
--    state entry and leave once on exit; do not poll state from an update
--    callback merely to trigger a cooldown-backed action.
--
-- 6. FORBIDDEN LEGACY FIELDS.
--    The cart builder rejects obsolete FSM fields rather than carrying a
--    compatibility path into runtime definitions:
--      'leaving_state' — use exiting_state
--      'derived_tags' and 'tag_groups' — use tag_derivations
--      'on_frame'     — use timeline apply/value/sample output
--      'tick'         — use update
--      'process_input' and 'run_checks' — use input handlers/transitions
--
-- RUNTIME MECHANICS — how the FSM runtime works under the hood.
--
-- 7. COMPOUND STATE AUTO-ENTRY.
--    Only an authored `initial` selects a main child automatically. A compound
--    state without one remains active without a main child until a transition
--    selects one. An explicit descendant path selects that child directly,
--    without entering and leaving a default sibling on the way. Concurrent
--    regions still start with their parent. Completion bindings precede entry;
--    entering_state constructs its targets before autoplay samples them.
--    Both finish before descending into each active child. This ensures
--    that /shrine enters its authored initial /shrine/entering, and that all
--    selected regions are initialized before the first update/draw.
--
-- 8. CONCURRENT REGIONS (is_concurrent = true).
--    A state marked is_concurrent runs in parallel with the main (non-concurrent)
--    substate.  It has its own state machine lifecycle (entry, update, event
--    dispatch) but shares the same target object.  When the parent state
--    becomes active, the runtime enters the current main child first and then
--    enters all concurrent siblings.  During dispatch_event, the current main
--    child is dispatched first, then all concurrent siblings.  During
--    update(), the main child runs first, then concurrent siblings.
--    Example: player's sword region runs alongside the movement states.
--
-- 9. TAG DERIVATIONS.
--    Tag derivations declared in the FSM root definition are evaluated after
--    every state transition via tags.sync().  The runtime:
--    (a) collects all active state tags from the current state tree (including
--        concurrent regions, recursively), then
--    (b) runs the derivation rules to compute derived tags, and
--    (c) diffs against previously applied tags to retain/release the FSM's
--        contribution in the target object's aggregate tag state.
--    Derivation rules support: any (array = any-of), all, and none operators.
--    Rules can chain — derived tags can reference other derived tags.
--
-- 10. CRITICAL SECTIONS AND TRANSITION QUEUES.
--    During entering_state and exiting_state callbacks, the FSM is in a
--    critical section.  Any transition request during a critical section is
--    queued and processed after the section ends.  This prevents re-entrant
--    state changes that would corrupt the state tree.
--
-- 11. POP_AND_TRANSITION (history stack).
--     Each region maintains a bounded history stack (max 10 entries).  When a
--     state transitions away, the previous state_id is pushed.  Calling
--     pop_and_transition() restores the most recent state — used for temporary
--     interruptions like player freeze (seal dissolution → pop back to
--     previous movement state).  If the local stack is empty, it delegates
--     to the parent state.
--
-- 12. EVENT DISPATCH AND BUBBLING.
--     dispatch_event() delivers an event depth-first: current child first,
--     then concurrent siblings.  If no child handles it, the event bubbles
--     up to the parent, then grandparent, etc.  Root-level `on` handlers
--     catch events that no substate claimed.  The `emitter` field in `on`
--     entries provides per-handler emitter filtering, so a handler can
--     restrict to events from a specific source object.

local clock<const> = require('cartlib/clock')
local frame_program<const> = require('cartlib/fsm/frame_program')

local state_definition<const> = {}
state_definition.__index = state_definition

local no_op<const> = 'no_op'
local ignored_relative_segments<const> = { [''] = true, ['.'] = true }
local default_event_filter<const> = {}
local unfiltered_event_filter<const> = {}
-- Compiled definition lanes are read-only once published. A leaf need
-- not own an empty child map, child order, or event-handler map.
local empty_definition_lane<const> = {}
local transition_no_op<const> = 0
local transition_path<const> = 1
local transition_callback<const> = 2
local compile_definition_transitions

local assert_rebind_compatible

local make_def_id<const> = function(id, parent)
	if not parent then
		return id
	end
	local separator<const> = parent.parent and '/' or ':/'
	return parent.def_id .. separator .. id
end

local compile_event_handlers<const> = function(actions)
	if actions == nil then
		return empty_definition_lane
	end
	local handlers<const> = {}
	for name, action in pairs(actions) do
		local emitter
		local unfiltered
		if type(action) == 'table' and action.emitter ~= nil then
			if action.emitter then
				emitter = action.emitter
				if type(emitter) == 'table' and emitter.id ~= nil then
					emitter = emitter.id
				end
			else
				unfiltered = true
			end
		end
		handlers[name] = { source = action, emitter = emitter, unfiltered = unfiltered }
	end
	return handlers
end

local collect_event_list<const> = function(def, list, seen)
	for name, handler in pairs(def.on) do
		local emitter<const> = handler.emitter
		local unfiltered<const> = handler.unfiltered
		local filters = seen[name]
		if not filters then
			filters = {}
			seen[name] = filters
		end
		local key<const> = unfiltered and unfiltered_event_filter or emitter or default_event_filter
		if not filters[key] then
			list[#list + 1] = { name = name, emitter = emitter, unfiltered = unfiltered }
			filters[key] = true
		end
	end
	local states<const> = def.states
	local state_ids<const> = def.state_ids
	for i = 1, def.state_count do
		collect_event_list(states[state_ids[i]], list, seen)
	end
end

-- compile_tag_derivations: parses the raw tag_derivations table from the FSM
-- definition into an ordered array of compiled rules.  Each rule has:
--   derived_tag (string): the tag to add/remove on the target.
--   any (array|nil): derived_tag is true if ANY of these source tags is active.
--   all (array|nil): derived_tag requires ALL of these to be active.
--   none (array|nil): derived_tag requires NONE of these to be active.
-- Short-form: if spec is a plain array, it is treated as an any-of rule.
-- Full-form: spec is { any = [...], all = [...], none = [...] }.
-- Rules are sorted by derived_tag name for deterministic evaluation order.
-- The runtime evaluates rules in a fixed-point loop to resolve chains.
local compile_tag_derivations<const> = function(raw)
	if raw == nil then
		return nil
	end
	local derived_tags<const> = {}
	for derived_tag in pairs(raw) do
		derived_tags[#derived_tags + 1] = derived_tag
	end
	table.sort(derived_tags)
	local compiled<const> = {}
	for i = 1, #derived_tags do
		local derived_tag<const> = derived_tags[i]
		local spec<const> = raw[derived_tag]
		local rule
		if spec[1] ~= nil then
			rule = {
				derived_tag = derived_tag,
				any = spec,
			}
		else
			rule = {
				derived_tag = derived_tag,
				any = spec.any,
				all = spec.all,
				none = spec.none,
			}
		end
		compiled[#compiled + 1] = rule
	end
	return compiled
end

function state_definition.new(id, def, root, parent)
	local self<const> = setmetatable({}, state_definition)
	self.id = id
	self.parent = parent
	self.root = root or self
	if self.root == self then
		-- Machine input/update work follows its root clock. Event dispatch remains
		-- immediate, while timelines retain their own independently authored clock.
		self.clock_source = def.clock_source or clock.gameplay
	end
	self.def_id = def.def_id or make_def_id(id, parent)
	self.data = def.data
	self.initial = def.initial
	self.on = compile_event_handlers(def.on)
	self.update = def.update
	self.entering_state = def.entering_state
	self.exiting_state = def.exiting_state
	local input_event_handlers<const> = def.input_event_handlers
	self.is_concurrent = def.is_concurrent or false
	local input_eval<const> = def.input_eval
	if input_eval ~= nil then
		self.input_eval_first = input_eval == 'first'
	elseif parent then
		self.input_eval_first = parent.input_eval_first
	else
		self.input_eval_first = false
	end
	self.input_event_handlers = input_event_handlers
	self.input_handler_count = input_event_handlers and #input_event_handlers or 0
	self.timelines = def.timelines
	self.actioneffects = def.actioneffects
	local transition_guards<const> = def.transition_guards
	self.can_enter = transition_guards and transition_guards.can_enter
	self.can_exit = transition_guards and transition_guards.can_exit
	self.tags = def.tags
	if self.root == self then
		self.tag_derivations = compile_tag_derivations(def.tag_derivations)
	end

	local source_states<const> = def.states
	local states = empty_definition_lane
	local state_ids = empty_definition_lane
	if source_states ~= nil then
		states = {}
		state_ids = {}
		for state_id, state_def in pairs(source_states) do
			local child<const> = state_definition.new(state_id, state_def, self.root, self)
			states[state_id] = child
		end
	end
	self.states = states

	-- Compiled definitions own immutable traversal order, tag membership and the
	-- dense concurrent lane that can execute frame work. Actors use these
	-- retained plans instead of rediscovering topology every frame.
	local state_count = 0
	local concurrent_states
	local concurrent_state_count = 0
	local frame_concurrent_states
	local frame_concurrent_state_count = 0
	local has_current_frame_work = false
	for state_id, child in pairs(states) do
		state_count = state_count + 1
		state_ids[state_count] = state_id
		if not child.is_concurrent and child.has_subtree_frame_work then
			has_current_frame_work = true
		end
		if child.is_concurrent then
			if concurrent_states == nil then
				concurrent_states = {}
			end
			concurrent_state_count = concurrent_state_count + 1
			concurrent_states[concurrent_state_count] = child
			if child.has_subtree_frame_work then
				if frame_concurrent_states == nil then
					frame_concurrent_states = {}
				end
				frame_concurrent_state_count = frame_concurrent_state_count + 1
				frame_concurrent_states[frame_concurrent_state_count] = child
			end
		end
	end
	self.state_ids = state_ids
	self.state_count = state_count
	self.concurrent_states = concurrent_states
	self.concurrent_state_count = concurrent_state_count
	self.frame_concurrent_states = frame_concurrent_states
	self.frame_concurrent_state_count = frame_concurrent_state_count
	self.has_current_frame_work = has_current_frame_work
	self.has_local_frame_work = self.update ~= nil or self.input_handler_count ~= 0
	self.has_subtree_frame_work = self.has_local_frame_work or has_current_frame_work or frame_concurrent_state_count ~= 0
	if self.root == self then
		self.execution_layout = {}
		compile_definition_transitions(self)
		local list<const> = {}
		local seen<const> = {}
		collect_event_list(self, list, seen)
		self.event_list = list
	end
	return self
end

assert_rebind_compatible = function(previous, replacement)
	if previous.clock_source ~= replacement.clock_source then
		error('cannot rebind state definition "' .. previous.def_id .. '": clock source changed.')
	end
	local previous_states<const> = previous.states
	local previous_state_ids<const> = previous.state_ids
	for i = 1, previous.state_count do
		local state_id<const> = previous_state_ids[i]
		local previous_child<const> = previous_states[state_id]
		local replacement_child<const> = replacement.states[state_id]
		if replacement_child == nil then
			error('cannot rebind state definition "' .. previous.def_id .. '": state "' .. state_id .. '" was removed.')
		end
		if previous_child.is_concurrent ~= replacement_child.is_concurrent then
			error('cannot rebind state definition "' .. previous_child.def_id .. '": concurrent role changed.')
		end
		assert_rebind_compatible(previous_child, replacement_child)
	end
	local replacement_states<const> = replacement.states
	local replacement_state_ids<const> = replacement.state_ids
	for i = 1, replacement.state_count do
		local state_id<const> = replacement_state_ids[i]
		if previous_states[state_id] == nil and replacement_states[state_id].is_concurrent then
			error('cannot rebind state definition "' .. previous.def_id .. '": concurrent state "' .. state_id .. '" was added.')
		end
	end
end

local resolve_state_key<const> = function(definition, state_id)
	local states<const> = definition.states
	if states[state_id] then
		return state_id
	end
	local underscore<const> = '_' .. state_id
	if states[underscore] then
		return underscore
	end
	local hash<const> = '#' .. state_id
	if states[hash] then
		return hash
	end
	return nil
end

local append_definition_path_segment<const> = function(plan, ctx, segment, path)
	if ignored_relative_segments[segment] then
		return ctx
	end
	if segment == '..' then
		local count<const> = plan.count
		if count > 0 then
			plan[count * 2 - 1] = nil
			plan[count * 2] = nil
			plan.count = count - 1
			return ctx.parent
		end
		if not ctx.parent then
			error('path "' .. path .. '" attempts to go above root.')
		end
		plan.up = plan.up + 1
		return ctx.parent
	end
	local key<const> = resolve_state_key(ctx, segment)
	if not key then
		local states<const> = ctx.states
		if not states then
			error('state "' .. tostring(ctx.id) .. '" does not define substates.')
		end
		local children<const> = {}
		for child_id in pairs(states) do
			children[#children + 1] = child_id
		end
		error('no state "' .. segment .. '" under "' .. tostring(ctx.def_id) .. '". children: ' .. table.concat(children, ', '))
	end
	local child<const> = ctx.states[key]
	local count<const> = plan.count + 1
	plan.count = count
	plan[count * 2 - 1] = key
	plan[count * 2] = child.is_concurrent
	return child
end

local compile_definition_path_plan<const> = function(origin_definition, path)
	local len<const> = #path
	if len == 0 then
		error('empty path is invalid.')
	end
	local i = 1
	local absolute<const> = string.byte(path, 1) == 47
	local plan<const> = { abs = absolute, up = 0, count = 0 }
	local ctx = absolute and origin_definition.root or origin_definition
	if absolute then
		i = 2
	elseif string.byte(path, 1) == 46 and string.byte(path, 2) == 47 then
		i = 3
	else
		while string.byte(path, i) == 46 and string.byte(path, i + 1) == 46 and string.byte(path, i + 2) == 47 do
			if not ctx.parent then
				error('path "' .. path .. '" attempts to go above root.')
			end
			plan.up = plan.up + 1
			ctx = ctx.parent
			i = i + 3
		end
	end
	while i <= len do
		local byte<const> = string.byte(path, i)
		if byte == 47 then
			i = i + 1
		elseif byte == 91 and string.byte(path, i + 1) == 39 then
			i = i + 2
			local segment = ''
			local closed
			while i <= len do
				local character<const> = string.byte(path, i)
				i = i + 1
				if character == 92 then
					if i <= len then
						segment = segment .. string.char(string.byte(path, i))
						i = i + 1
					end
				elseif character == 39 then
					if string.byte(path, i) ~= 93 then
						error('unterminated quoted segment in path "' .. path .. '".')
					end
					i = i + 1
					closed = true
					break
				else
					segment = segment .. string.char(character)
				end
			end
			if not closed then
				error('unterminated quoted segment in path "' .. path .. '".')
			end
			ctx = append_definition_path_segment(plan, ctx, segment, path)
		else
			local start<const> = i
			while i <= len and string.byte(path, i) ~= 47 do
				i = i + 1
			end
			ctx = append_definition_path_segment(plan, ctx, string.sub(path, start, i - 1), path)
		end
	end
	if not absolute and plan.up == 0 and plan.count == 0 then
		error('empty path is invalid.')
	end
	return plan
end

local get_definition_path_plan<const> = function(origin_definition, path)
	local cache = origin_definition.path_plans
	if cache then
		local cached<const> = cache[path]
		if cached then
			return cached
		end
	else
		cache = {}
		origin_definition.path_plans = cache
	end
	local plan<const> = compile_definition_path_plan(origin_definition, path)
	cache[path] = plan
	return plan
end

local compile_transition<const> = function(definition, spec)
	local action = spec
	if type(action) == 'table' then
		action = action.go
	end
	if type(action) == 'string' then
		if action == no_op then
			return transition_no_op
		end
		return transition_path, get_definition_path_plan(definition, action)
	end
	return transition_callback, action
end

-- Number the mutable records in preorder. A compound's interval covers only
-- its own execution storage and that of descendants, not its stateless leaves.
compile_definition_transitions = function(definition)
	local root<const> = definition.root
	local needs_slot = definition == root or definition.state_count ~= 0
		or definition.data ~= nil or definition.input_handler_count ~= 0
	for _, handler in pairs(definition.on) do
		handler.kind, handler.transition = compile_transition(definition, handler.source)
		handler.source = nil
	end
	local timelines<const> = definition.timelines
	if timelines ~= nil then
		local bindings<const> = {}
		for key, config in pairs(timelines) do
			local on_finished
			if config.on_finished ~= nil then
				local kind<const>, transition<const> = compile_transition(definition, config.on_finished)
				on_finished = function(_target, machine)
					machine:enter_critical_section()
					machine:execute_transition(definition, kind, transition)
					machine:leave_critical_section()
				end
			end
			local binding<const> = {
				id = config.id or key,
				def = config.def,
				autoplay = config.autoplay == nil or config.autoplay,
				stop_on_exit = config.stop_on_exit == nil or config.stop_on_exit,
				target_path = config.target_path,
				play_options = config.play_options,
				on_finished = on_finished,
			}
			bindings[#bindings + 1] = binding
			if config.def then
				if root.registrations == nil then root.registrations = {} end
				local registrations<const> = root.registrations
				registrations[#registrations + 1] = binding
			end
			if config.target_path ~= nil then
				needs_slot = true
				definition.has_target_paths = true
			end
		end
		definition.timelines = bindings
	end
	local input_handlers<const> = definition.input_event_handlers
	local input_count<const> = definition.input_handler_count
	if input_count ~= 0 then
		local patterns<const> = {}
		local player_indices
		local kinds<const> = {}
		local transitions<const> = {}
		for i = 1, input_count do
			local entry<const> = input_handlers[i]
			patterns[i] = entry.pattern
			local entry_player_index<const> = entry.player_index
			if entry_player_index ~= nil then
				if player_indices == nil then
					player_indices = {}
				end
				player_indices[i] = entry_player_index
			end
			kinds[i], transitions[i] = compile_transition(definition, entry)
		end
		definition.input_patterns = patterns
		definition.input_player_indices = player_indices
		definition.input_transition_kinds = kinds
		definition.input_transitions = transitions
	end
	definition.input_event_handlers = nil
	local layout<const> = root.execution_layout
	if needs_slot then
		local slot<const> = #layout + 1
		definition.slot = slot
		layout[slot] = definition
	end
	if definition.tags or definition.tag_derivations then root.has_tags = true end
	if definition.state_count ~= 0 then
		local ids<const> = definition.state_ids
		local states<const> = definition.states
		for i = 1, definition.state_count do
			compile_definition_transitions(states[ids[i]])
		end
		definition.last_slot = #layout
	end
	if definition.has_subtree_frame_work then
		definition.frame_evaluator = frame_program.bind_state_evaluator(definition, no_op)
	end
end

return {
	assert_rebind_compatible = assert_rebind_compatible,
	bind_state_path = get_definition_path_plan,
	state_definition = state_definition,
	transition_path = transition_path,
	transition_callback = transition_callback,
	no_op = no_op,
}
