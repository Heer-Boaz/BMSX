local state<const> = {}

local clock<const> = require('cartlib/clock')

local custom_visual<const> = require('cartlib/component/custom_visual_component')

local prefab<const> = require('cartlib/world/prefab')

local registry<const> = require('cartlib/registry')

local scene<const> = require('cartlib/world/scene')

local scene_plan<const> = require('cartlib/world/scene_plan')

local world<const> = require('cartlib/world/world')

local world_object<const> = require('cartlib/world/world_object')

local actor_id<const> = 'cartlib_test.boundary_actor'

local empty_scene_plan<const> = scene_plan.compile({ objects = {} })

prefab.define({ def_id = actor_id, class = world_object })

local first<const> = function()
	local state<const> = state
	assert(not state.receipt.reached, 'admission happened before the update completed')
	state.scene:dispose(function()
		assert(not state.receipt.reached, 'admission escaped into an unload callback')
		-- Callback-requested teardown stays in the current structural scope;
		-- it must not publish the enclosing update's admission point.
		local nested<const> = scene.new(empty_scene_plan)
		nested:spawn(actor_id, {})
		nested:dispose()
		assert(not state.receipt.reached, 'nested disposal admitted an external edit')
		state.unloaded = true
	end)
	if state.stop_schedule then world.set_gameplay_clock_running(false) end
end

local last<const> = function()
	local state<const> = state
	assert(state.unloaded and not state.receipt.reached,
	'between-group publication exposed the remainder of an old schedule')
	state.last_ran = true
end

local ticks<const> = {
	{ group = 10, clock_source = clock.frame, update = first },
	{ group = 20, clock_source = clock.frame, update = last },
}

local configure<const> = function(framebuffer_count, configured_ticks)
	world.configure({ framebuffer_count = framebuffer_count, gameplay_interval_vblanks = 1,
		frame_interval_vblanks = 1, spaces = { 'main' }, ticks = configured_ticks })
end

prefab.define({
	def_id = 'cartlib_test.boundary_visual', class = world_object,
	components = { custom_visual.factory({ draw = function(visual)
				local owner<const> = visual.owner
				local state<const> = owner.state
				state.draws = state.draws + 1
				owner:mark_for_disposal()
				assert(owner._world_object_index ~= nil and registry:get(owner.id) == owner,
				'render disposed its current visual while command construction was active')
				assert(not state.receipt.reached, 'render admitted an edit before submission')
		end }) },
})

return {
	kind = 'unit',
	setup = function()
		configure(1, {})
	end,
	tests = {
		publication_includes_lifecycle_completion = function(t)
			world.clear()
			-- This fixture drives its own schedule on the cart's started World.
			configure(1, ticks)
			for mode = 1, 2 do
				state.stop_schedule = mode == 2
				state.last_ran = false
				state.unloaded = false
				state.scene = scene.new(empty_scene_plan)
				local actor<const> = state.scene:spawn(actor_id, {})
				state.receipt = world.request_mutation_boundary()
				local other_receipt<const> = world.request_mutation_boundary()
				assert(other_receipt == state.receipt, 'concurrent waiters did not share one rendezvous')
				world.update()
				assert(state.receipt.reached and other_receipt.reached and actor._world_object_index == nil and state.unloaded,
				'update boundary did not include lifecycle completion')
				assert(state.last_ran == (mode == 1), 'clock change did not terminate the old schedule')
				world.set_gameplay_clock_running(true)
			end
			-- Empty and suspended gameplay schedules must also publish; admission is
			-- independent of whether this pass has any gameplay systems to execute.
			configure(1, {})
			local receipt<const> = world.request_mutation_boundary()
			world.update()
			assert(receipt.reached, 'empty schedule stranded the request')
			local next_receipt<const> = world.request_mutation_boundary()
			assert(next_receipt ~= receipt and not next_receipt.reached, 'request reused an already completed receipt')
			world.set_gameplay_clock_running(false)
			world.update()
			world.set_gameplay_clock_running(true)
			assert(next_receipt.reached, 'paused gameplay schedule stranded the request')

			-- Both real render paths and GPU submission.
			for pages = 1, 2 do
				configure(pages, {})
				local render_state<const> = { draws = 0, receipt = world.request_mutation_boundary() }
				local a<const> = world.spawn('cartlib_test.boundary_visual', { state = render_state })
				local b<const> = world.spawn('cartlib_test.boundary_visual', { state = render_state })
				world.render()
				assert(render_state.draws == 2 and render_state.receipt.reached,
				'render skipped a visual or failed to publish its completed boundary')
				assert(a._world_object_index == nil and b._world_object_index == nil,
				'render failed to commit its structural mutations')
				world.clear()
			end
			configure(1, {})
		end,
	},
}
