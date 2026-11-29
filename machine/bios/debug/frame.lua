-- A compiler scope for an ancestor pinned by its own thread's evaluation call.
-- Names/locations come from installed symbols, never copied guest values.
local stack<const> = require('debug/software_stack')
local get_register<const> = require('debug/frame_record').get_register
local set_register<const> = require('debug/frame_record').set_register
local capture_owner<const> = require('debug/frame_record').capture_owner
local captures<const> = require('kernel/capture_access')
local cells<const> = require('kernel/gc_capture_trace').internal
local scopes<const> = require('debug/scopes')
local lifetimes<const> = require('debug/frame_scopes')
local raise<const> = require('kernel/raise')

local frame<const> = {}

-- Resolve the selected ancestor at its actual suspension, not the evaluator's PC.
function frame.list(frame_index)
	local selected<const> = stack.frame(frame_index)
	if not selected then return nil, 'No such stopped frame.' end
	return scopes.list(selected.rom, selected.fn, selected.pc)
end

function frame.resolve(frame_index, inline_depth)
	local selected<const> = stack.frame(frame_index)
	if not selected then return nil, 'No such stopped frame.' end
	return scopes.resolve(selected.rom, selected.fn, selected.pc, inline_depth)
end

function frame.open(frame_index, names)
	local selected<const>, owner<const> = stack.frame(frame_index)
	local basis<const> = selected.basis
	local scope<const> = lifetimes.open(owner)
	-- The compiler's name index is not part of an escaped accessor's lifetime.
	return {
		names = names,
		read = function(location)
			local thread<const> = scope.thread
			if thread == nil then
				raise('Selected frame evaluation has ended.')
			end
			if location.is_address then
				return location.index
			end
			if location.upvalue then
				return captures.read(cells.capture_address(blua32.payload(capture_owner(thread, basis, location.index)), location.index))
			end
			return get_register(thread, basis, location.index)
		end,
		write = function(location, value)
			local thread<const> = scope.thread
			if thread == nil then
				raise('Selected frame evaluation has ended.')
			end
			if location.upvalue then
				captures.write(cells.capture_address(blua32.payload(capture_owner(thread, basis, location.index)), location.index), value)
			else
				set_register(thread, basis, location.index, value)
			end
		end,
		close = function()
			-- Escaped compiled closures retain the accessors, not a live stack borrow.
			lifetimes.close(scope)
		end,
	}
end

return frame
