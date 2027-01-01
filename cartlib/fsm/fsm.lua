-- fsm.lua
-- Compile a shared state hierarchy and execution layout for carts.
-- Callbacks receive the actor and a shared state definition. Treat the
-- definition as read-only. Independent playback belongs to actor timelines.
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
--    entering_state, then waits for the reply purely via listen = { ... }.
--    No polling, no pending flag, no sub-state boolean — the FSM state IS
--    the waiting mechanism.
--
--      waiting_for_answer = {
--        entering_state = function(self)
--            self:emit('query.requested')
--        end,
--        listen = { ['query.answered'] = function(self, _s, e)
--            return e.success and '/state_success' or '/state_failure'
--        end },
--      }
--
-- 3. SHARED TIMELINE DEFINITIONS.
--    Names address actor-owned playbacks. Distinct states may supply
--    different programs for one name, even across machines:
--      fall = { timelines = { body = { def = falling, on_finished = '/rise' } } }
--      rise = { timelines = { body = { def = rising, on_finished = '/idle' } } }
--    All definitions are admitted before state entry. For a common default
--    declare it once on the root with autoplay = false and omit def on use.
--    State-local targets and completion actions belong only to that playback.
--    Use play_options to select parameters after entering_state. A selector
--    can return an existing options table without constructing new frames.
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
-- 11. EVENT DISPATCH AND BUBBLING.
--     One event observes one selection. Its transitions run in request
--     order afterwards. Leaving a branch retires its outstanding requests.
--     Direct dispatch visits only 'on'; emitter delivery visits only 'listen'.
--     Both search the current child, then concurrent siblings, then the
--     parent if no child handled the input. Only listeners filter emitters.

local clock<const> = require('cartlib/clock')
local frame_program<const> = require('cartlib/fsm/frame_program')
local timeline_program<const> = require('cartlib/timeline/program')

-- A compiled state holds only what it has: an absent field means none, or
-- false. Every state of every registered machine stays in work memory, so a
-- stored default is paid for hundreds of times.
--
-- A transition is the state it goes to, { decide = function } when the cart
-- decides, or false for 'no_op'. Asking a record for its field costs a tenth
-- of asking a value for its type.
local state_definition<const> = {}

local no_op<const> = 'no_op'
local ignored_relative_segments<const> = { [''] = true, ['.'] = true }
local default_event_filter<const> = {}

-- 'machine:/state/child', for errors and traces.
local describe_state<const> = function(state)
	local path = ''
	while state.parent do
		path = '/' .. state.id .. path
		state = state.parent
	end
	if path == '' then return state.id end
	return state.id .. ':' .. path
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

-- One step of a path: itself, the parent, or a child by its name.
local follow_segment<const> = function(state, segment, path)
	if ignored_relative_segments[segment] then
		return state
	end
	if segment == '..' then
		if not state.parent then
			error('path "' .. path .. '" attempts to go above root.')
		end
		return state.parent
	end
	local states<const> = state.states
	if states then
		local child<const> = states[segment] or states['_' .. segment] or states['#' .. segment]
		if child then
			return child
		end
	end
	local children<const> = {}
	if states then
		for child_id in pairs(states) do
			children[#children + 1] = child_id
		end
	end
	error('no state "' .. segment .. '" under "' .. describe_state(state) .. '". children: ' .. table.concat(children, ', '))
end

local read_path<const> = function(origin, path)
	local len<const> = #path
	local state = origin
	local i = 1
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
			state = follow_segment(state, segment, path)
		else
			local start<const> = i
			while i <= len and string.byte(path, i) ~= 47 do
				i = i + 1
			end
			state = follow_segment(state, string.sub(path, start, i - 1), path)
		end
	end
	return state
end

-- The state a path names, or false for 'no_op'. A path is read once: an
-- absolute one for the whole machine, a relative one for the state it starts
-- from.
local find_state<const> = function(root, origin, path)
	local target = root.paths[path]
	if target ~= nil then
		return target
	end
	if string.byte(path, 1) == 47 then
		target = read_path(root, path)
		root.paths[path] = target
		return target
	end
	local paths = origin.relative_paths
	if not paths then
		paths = {}
		origin.relative_paths = paths
	end
	target = paths[path]
	if not target then
		target = read_path(origin, path)
		if target == origin then
			error('empty path is invalid.')
		end
		paths[path] = target
	end
	return target
end

-- What exists only while one machine is compiled: the decisions by their
-- function, which many states share, and the subscriptions by their filter.
local compile_transition<const> = function(compilation, definition, spec)
	if type(spec) == 'table' then
		spec = spec.go
	end
	if type(spec) == 'string' then
		return find_state(compilation.root, definition, spec)
	end
	local decisions<const> = compilation.decisions
	local decision = decisions[spec]
	if not decision then
		decision = { decide = spec }
		decisions[spec] = decision
	end
	return decision
end

local compile_transitions<const> = function(compilation, definition, actions)
	local transitions<const> = {}
	for name, action in pairs(actions) do
		transitions[name] = compile_transition(compilation, definition, action)
	end
	return transitions
end

-- Without an emitter a listener hears its own actor; `emitter = false` hears
-- everyone. Equal name and emitter in several states are one subscription.
local compile_listeners<const> = function(compilation, definition, actions)
	local subscriptions<const> = compilation.subscriptions
	local emitters
	for name, action in pairs(actions) do
		local emitter
		if type(action) == 'table' then emitter = action.emitter end
		if type(emitter) == 'table' then emitter = emitter.id end
		if emitter ~= nil then
			emitters = emitters or {}
			emitters[name] = emitter
		end
		local filters = subscriptions[name]
		if not filters then
			filters = {}
			subscriptions[name] = filters
		end
		local key<const> = emitter == nil and default_event_filter or emitter
		if not filters[key] then
			local list<const> = compilation.root.event_list
			list[#list + 1] = { name = name, emitter = emitter }
			filters[key] = true
		end
	end
	definition.listen_emitters = emitters
end

-- A state keeps the timelines it plays. One with autoplay = false is only
-- registered with the actor, for the states and the code which play it.
local compile_timelines<const> = function(compilation, definition, timelines)
	local root<const> = compilation.root
	local bindings
	for key, config in pairs(timelines) do
		local program<const> = config.def and timeline_program.compile(config.def)
		local binding<const> = { id = config.id or key, program = program }
		binding.phase = config.phase
		binding.clock_source = config.clock_source
		binding.auto_tick = config.auto_tick
		if program then
			root.registrations = root.registrations or {}
			local registrations<const> = root.registrations
			registrations[#registrations + 1] = binding
		end
		if config.autoplay ~= false then
			if config.stop_on_exit == false then binding.stop_on_exit = false end
			if type(config.play_options) == 'function' then
				binding.select_options = config.play_options
			else
				binding.play_options = config.play_options
			end
			if config.on_finished ~= nil then
				binding.state = definition
				binding.on_finished = compile_transition(compilation, definition, config.on_finished)
			end
			if config.target_path ~= nil then
				binding.target_path = config.target_path
				definition.has_target_paths = true
			end
			bindings = bindings or {}
			bindings[#bindings + 1] = binding
		end
	end
	definition.timelines = bindings
end

local compile_input<const> = function(compilation, definition, handlers, input_eval_first)
	local patterns<const> = {}
	local player_indices
	local transitions<const> = {}
	for i = 1, #handlers do
		local entry<const> = handlers[i]
		patterns[i] = entry.pattern
		if entry.player_index ~= nil then
			player_indices = player_indices or {}
			player_indices[i] = entry.player_index
		end
		transitions[i] = compile_transition(compilation, definition, entry)
	end
	definition.input_patterns = patterns
	definition.input_player_indices = player_indices
	definition.input_transitions = transitions
	if input_eval_first then definition.input_eval_first = true end
end

-- Transitions name states anywhere in the machine, so they are compiled after
-- the whole tree exists. Number the mutable records in preorder. A compound's
-- interval covers only its own execution storage and that of descendants, not
-- its stateless leaves.
local compile_behavior
compile_behavior = function(compilation, definition, source, input_eval_first)
	local root<const> = compilation.root
	if source.input_eval ~= nil then input_eval_first = source.input_eval == 'first' end
	if source.on then definition.on = compile_transitions(compilation, definition, source.on) end
	if source.listen then
		definition.listen = compile_transitions(compilation, definition, source.listen)
		compile_listeners(compilation, definition, source.listen)
	end
	if source.timelines then compile_timelines(compilation, definition, source.timelines) end
	if source.input_event_handlers then
		compile_input(compilation, definition, source.input_event_handlers, input_eval_first)
	end
	if definition.tags or definition.tag_derivations then root.has_tags = true end
	local layout<const> = root.execution_layout
	local states<const> = definition.states
	if states or definition == root or definition.input_patterns or definition.has_target_paths then
		local slot<const> = #layout + 1
		definition.slot = slot
		layout[slot] = definition
	end
	if states then
		for id, child in pairs(states) do
			compile_behavior(compilation, child, source.states[id], input_eval_first)
		end
		definition.last_slot = #layout
	end
end

-- The tree with the callbacks, and the dense concurrent lanes that actors use
-- instead of rediscovering topology every frame.
local compile_tree
compile_tree = function(id, def, parent)
	local self<const> = { id = id, parent = parent }
	self.initial = def.initial
	self.update = def.update
	if parent then
		self.entering_state = def.entering_state
		self.exiting_state = def.exiting_state
	end
	if def.is_concurrent then self.is_concurrent = true end
	self.actioneffects = def.actioneffects
	local transition_guards<const> = def.transition_guards
	if transition_guards then
		self.can_enter = transition_guards.can_enter
		self.can_exit = transition_guards.can_exit
	end
	self.tags = def.tags

	local states
	local concurrent_states
	local frame_concurrent_states
	local has_current_frame_work = false
	if def.states then
		states = {}
		for state_id, state_def in pairs(def.states) do
			states[state_id] = compile_tree(state_id, state_def, self)
		end
		for _, child in pairs(states) do
			if child.is_concurrent then
				concurrent_states = concurrent_states or {}
				concurrent_states[#concurrent_states + 1] = child
				if child.frame_evaluator then
					frame_concurrent_states = frame_concurrent_states or {}
					frame_concurrent_states[#frame_concurrent_states + 1] = child
				end
			elseif child.frame_evaluator then
				has_current_frame_work = true
			end
		end
	end
	self.states = states
	self.concurrent_states = concurrent_states
	self.frame_concurrent_states = frame_concurrent_states
	local has_inputs<const> = def.input_event_handlers ~= nil
	if states and (def.update or has_inputs) then self.has_local_frame_work = true end
	self.frame_evaluator = frame_program.select_evaluator(self, has_inputs, has_current_frame_work)
	return self
end

function state_definition.new(id, def)
	local root<const> = compile_tree(id, def)
	-- Machine input/update work follows its root clock. Event dispatch remains
	-- immediate, while timelines retain their own independently authored clock.
	root.clock_source = def.clock_source or clock.gameplay
	root.tag_derivations = compile_tag_derivations(def.tag_derivations)
	root.paths = { [no_op] = false }
	root.execution_layout = {}
	root.event_list = {}
	compile_behavior({ root = root, decisions = {}, subscriptions = {} }, root, def, false)
	return root
end

return {
	describe_state = describe_state,
	find_state = find_state,
	state_definition = state_definition,
}
