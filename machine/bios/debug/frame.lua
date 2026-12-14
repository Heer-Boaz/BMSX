-- A compiler scope for an ancestor pinned by its own thread's evaluation call.
-- Studio can supply locations; the physical monitor borrows slots directly.
local running<const> = __bmsx_coroutine_running
local get_register<const> = __bmsx_get_frame_register
local set_register<const> = __bmsx_set_frame_register
local get_upvalue<const> = __bmsx_get_frame_upvalue
local set_upvalue<const> = __bmsx_set_frame_upvalue
local lifetimes<const> = require('debug/frame_scopes')
local raise<const> = __bmsx_error

local frame<const> = {}

function frame.open(frame_index, names, owner_frame)
	local scope<const> = lifetimes.open(running(), owner_frame)
	if names == nil then
		local thread<const> = function()
			if scope.thread == nil then raise('Selected frame evaluation has ended.') end
			return scope.thread
		end
		return {
			reg = function(index) return get_register(thread(), frame_index, index) end,
			upvalue = function(index) return get_upvalue(thread(), frame_index, index) end,
			setreg = function(index, value) set_register(thread(), frame_index, index, value) end,
			setupvalue = function(index, value) set_upvalue(thread(), frame_index, index, value) end,
			close = function() lifetimes.close(scope) end,
		}
	end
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
				return get_upvalue(thread, frame_index, location.index)
			end
			return get_register(thread, frame_index, location.index)
		end,
		write = function(location, value)
			local thread<const> = scope.thread
			if thread == nil then
				raise('Selected frame evaluation has ended.')
			end
			if location.upvalue then
				set_upvalue(thread, frame_index, location.index, value)
			else
				set_register(thread, frame_index, location.index, value)
			end
		end,
		close = function()
			-- Escaped compiled closures retain the accessors, not a live stack borrow.
			lifetimes.close(scope)
		end,
	}
end

return frame
