-- Studio reads id, active, parent and _components in place and classifies each
-- component by its metatable chain (studio/workbench/contrib/actor_lab/runtime.ts,
-- behavior_lens/runtime_components.ts).
-- world_object.lua
-- base class for all world objects (game entities)
--
-- DESIGN PRINCIPLES — object lifecycle and event subscription
--
-- 1. OBJECT LIFECYCLE ORDER.
--    _initialize() — World-owned common setup before custom initialization,
--                    component factories and ctor; identity/storage exist.
--    initialize()  — optional custom initialization; no subscriptions here.
--    onspawn()     — called after every batch object is constructed and its
--                    identity published. No super call needed.
--    _bind()       — binds every surviving batch object before activation.
--    _activate()   — begins attached components, then object on_activate().
--                    Initial objects wait for World:start(); runtime births
--                    activate after their batch has bound.
--    bind()       — override this in subclasses to subscribe to events.
--                   Called exactly once during the object's lifetime.
--    ondespawn()  — called when removed from the world, before final teardown.
--    _dispose()   — final component/subscription teardown after world removal;
--                   calls the optional unbind hook only after a matching bind.
--
-- 2. bind() / unbind() — event subscription lifecycle.
--    All external event subscriptions must be registered inside bind(), not
--    in ctor / new(). self:on() retains self as the subscriber,
--    so WorldObject teardown can remove them through remove_subscriber(self).
--
--    WRONG — subscribing in ctor (fires before object is active/ready):
--      function myobj:ctor()
--          self:on({ event = 'something', handler = self.on_something })
--      end
--    RIGHT — subscribing in bind():
--      function myobj:bind()
--          self:on({ event = 'something', emitter = 'src',
--              handler = self.on_something })
--      end
--    A one-shot connection to an emitter created after bind() belongs at that
--    creation boundary. Set subscriber = self and once = true; teardown still
--    owns early cleanup if the subscriber dies before the event is emitted.
--
--    An unbind hook releases resources acquired by bind. Common subscription
--    cleanup belongs to WorldObject and runs even when construction is canceled:
--      function myobj:unbind()
--          -- release the resources acquired by myobj:bind()
--      end
--
-- 3. NEVER CALL METHODS ON OTHER OBJECTS DIRECTLY FROM bind().
--    Subscriptions in bind() establish reactive wiring.  Do not reach into
--    other objects to mutate their state at bind()-time.  Emit an event and
--    let the other object respond, or use component activation for
--    initialisation that must happen on activate.
--
-- 4. DISPOSAL THROUGH THE WORLD.
--    self:mark_for_disposal() is the public terminal-lifecycle command. The
--    world commits the removal at the current tick-group barrier, or directly
--    when no group is active. `ondespawn()` remains the removal lifecycle hook;
--    `_dispose()` is the object-owned final component and subscription teardown
--    called by world after that removal.
--
-- 5. set_space() IS NOT despawn.
--    Moving an object to a non-active space removes it from the selected
--    space's retained system views without destroying it. Components and
--    subscriptions persist until the object's space is selected again.
local component_class_chain<const> = require('cartlib/component/component_class').chain
local is_instance<const> = require('cartlib/component/component_class').is_instance
local event_emitter<const> = require('cartlib/event_emitter')
local explicit_tag<const> = 1
local retained_tag<const> = 2
local world<const> = require('cartlib/world/world')

local world_object<const> = {}
world_object.__index = world_object

function world_object._initialize(self)
	self.visible = self.visible == nil or self.visible
	self.active = false
	local declared_tags<const> = self.tags
	if declared_tags ~= nil then
		local tags<const> = {}
		for tag in pairs(declared_tags) do
			tags[tag] = explicit_tag
		end
		self.tags = tags
	end
	self._components = {}
	self._bound = false
	self._constructed = false
end

-- on(spec) subscribes with self as subscriber and default emitter filter;
-- emit(event_name, payload) announces an event from self (cartlib/event_emitter).
world_object.on = event_emitter.on_as
world_object.emit = event_emitter.emit_as

-- set_space(space_id): moves this object into the named world space.
--   The object stays alive and subscribed. Its components and definition stop
--   appearing in retained views while another space is selected, then reappear
--   when its own space becomes active again.
function world_object:set_space(space_id)
	return world.set_object_space(self, space_id)
end

-- add_component(comp): requests one component attachment. During a system
-- group the object's component storage, lifecycle hooks, Registry identity and
-- active system views all commit together at the group barrier.
function world_object:add_component(comp)
	comp.owner = self
	if self._world_object_index ~= nil then
		return world.attach_component(comp)
	end
	self:_attach_component(comp)
	if self.active then
		comp:on_activate()
	end
	return comp
end

function world_object:_attach_component(comp)
	local classes<const> = component_class_chain(getmetatable(comp))
	local components<const> = self._components
	for class_index = 1, #classes do
		local class<const> = classes[class_index]
		if rawget(class, 'unique') then
			for component_index = 1, #components do
				local attached<const> = components[component_index]
				if attached._attached and is_instance(attached, class) then
					error('unique component already attached to "' .. self.id .. '"')
				end
			end
		end
	end
	comp._attached = true
	comp._attach_notified = false
	local component_index<const> = #components + 1
	components[component_index] = comp
	comp._owner_component_index = component_index
	-- _attach_notified marks a completed attach hook: World admission and the
	-- matching on_detach both start from it.
	if not self.marked_for_disposal then
		comp:on_attach()
		comp._attach_notified = true
	end
end

function world_object:get_component(class, id_local)
	local components<const> = self._components
	for index = 1, #components do
		local component<const> = components[index]
		if (id_local == nil or component.id_local == id_local) and is_instance(component, class) then
			return component
		end
	end
end

function world_object:remove_component(comp)
	comp._attached = false
	if self._world_object_index ~= nil then
		world.detach_component(comp)
	else
		self:_detach_component(comp)
	end
end

function world_object:_detach_component(comp)
	local components<const> = self._components
	local component_index<const> = comp._owner_component_index
	local last_component_index<const> = #components
	if component_index < last_component_index then
		local moved<const> = components[last_component_index]
		components[component_index] = moved
		moved._owner_component_index = component_index
	end
	components[last_component_index] = nil
	comp._owner_component_index = nil
	if comp._attach_notified then
		comp._attach_notified = false
		comp:on_detach()
	end
	comp._bound = false
	comp:unbind()
end

-- Tags live in one table, created by the first tag. Each entry counts its
-- contributions: bit 0 is the cart's explicit add/remove, every scoped producer
-- (FSM states, timeline intervals) retains two. The tag stays present until the
-- cart has removed its explicit contribution and every producer has released.
function world_object:has_tag(tag)
	local tags<const> = self.tags
	return tags ~= nil and tags[tag] ~= nil
end

function world_object:add_tag(tag)
	local tags<const> = self.tags
	if tags == nil then
		self.tags = { [tag] = explicit_tag }
		return
	end
	local count<const> = tags[tag]
	if count == nil then
		tags[tag] = explicit_tag
	elseif count & explicit_tag == 0 then
		tags[tag] = count + explicit_tag
	end
end

function world_object:remove_tag(tag)
	local tags<const> = self.tags
	local count<const> = tags and tags[tag]
	if count == nil or count & explicit_tag == 0 then
		return
	end
	if count == explicit_tag then
		tags[tag] = nil
	else
		tags[tag] = count - explicit_tag
	end
end

function world_object:_retain_tag(tag)
	local tags<const> = self.tags
	if tags == nil then
		self.tags = { [tag] = retained_tag }
		return
	end
	tags[tag] = (tags[tag] or 0) + retained_tag
end

function world_object:_release_tag(tag)
	local tags<const> = self.tags
	local count<const> = tags[tag] - retained_tag
	if count == 0 then
		tags[tag] = nil
	else
		tags[tag] = count
	end
end

function world_object:toggle_tag(tag)
	local tags<const> = self.tags
	local count<const> = tags and tags[tag]
	if count ~= nil and count & explicit_tag ~= 0 then
		self:remove_tag(tag)
	else
		self:add_tag(tag)
	end
end

-- World binds the whole admitted batch before activating any of its objects.
function world_object:_bind()
	if self.marked_for_disposal then
		return
	end
	if not self._bound then
		self._bound = true
		self:bind()
	end
	local components<const> = self._components
	for index = 1, #components do
		if self.marked_for_disposal then
			return
		end
		local component<const> = components[index]
		if component._attached then
			component:_bind()
		end
	end
end

function world_object:_activate()
	if self.marked_for_disposal then
		return
	end
	local components<const> = self._components
	local component_count<const> = #components
	self.active = true
	if self._world_object_index ~= nil then
		world.reconcile_object(self)
	end
	for i = 1, component_count do
		if self.marked_for_disposal or not self.active then
			return
		end
		local component<const> = components[i]
		if component._attached then
			component:on_activate()
		end
	end
	if not self.marked_for_disposal and self.active then
		self:on_activate()
	end
end

-- Gameplay-start work belongs here, after attached components have begun.
-- onspawn remains construction readiness, before event binding/activation.
function world_object:on_activate()
end

-- bind(): override in subclasses to register event subscriptions.
-- Called once by World before any batch object's components activate. self:on()
-- retains self so common teardown owns subscription cleanup.
function world_object:bind()
end

-- deactivate(): removes the object and its components from active scheduling
-- without removing it from the world. Component state and event subscriptions
-- are preserved. Disposal commits remove the same membership directly before
-- the object's despawn callback runs.
function world_object:deactivate()
	self.active = false
	if self._world_object_index ~= nil then
		world.reconcile_object(self)
	end
end

-- onspawn(): the ready/wiring boundary for a published construction batch.
-- Every peer is constructed and addressable; subscriptions bind afterward,
-- before any object or component activation. No super call needed.
function world_object:onspawn()
end

-- ondespawn(): called after world, space, Registry, and active membership have
-- been removed, while components and event state are still intact. Override
-- for despawn-specific cleanup; call the supermethod to emit 'despawn'.
function world_object:ondespawn()
	self:emit('despawn')
end

-- mark_for_disposal(): requests terminal removal from the world and deactivates
-- the object before the structural removal commit. The world owns that commit,
-- so this remains safe from update and event code.
world_object.mark_for_disposal = world.mark_for_disposal

-- _dispose(): object teardown invoked only after world has removed Registry,
-- space, and active membership. Cart code requests that transition through
-- mark_for_disposal(); it never tears down a live object directly.
function world_object:_dispose()
	local bound<const> = self._bound
	self._bound = false
	if bound then
		local unbind<const> = self.unbind
		if unbind ~= nil then
			unbind(self)
		end
	end
	local components<const> = self._components
	while #components > 0 do
		local component<const> = components[#components]
		component._attached = false
		self:_detach_component(component)
	end
	event_emitter:remove_subscriber(self)
end

return world_object
