-- A compiler scope for an ancestor pinned by its own thread's evaluation call.
-- Names/locations come from installed symbols, never copied guest values.
local running<const> = require('kernel/current_thread').running
local get_register<const> = require('debug/frame_record').get_register
local set_register<const> = require('debug/frame_record').set_register
local capture_owner<const> = require('debug/frame_record').capture_owner
local captures<const> = require('kernel/capture_access')
local frame_header<const> = require('debug/frame_record').header
local scopes<const> = require('debug/scopes')
local lifetimes<const> = require('debug/frame_scopes')
local cart_select<const>: *word = 0x08010420
local raise<const> = require('kernel/raise')

local frame<const> = {}

-- Resolve the selected ancestor at its actual suspension, not the evaluator's PC.
local suspension<const> = function(frame_index)
	local thread<const> = running()
	local function_address<const>, pc, _<const>, domain<const> = frame_header(thread, frame_index)
	local context<const>: *new_thread_record = blua32.payload(thread)
	if frame_index + 1 < (context.frame_depth & 0x3ffff) then
		local _<const>, _<const>, call_site<const> = frame_header(thread, frame_index + 1)
		pc = call_site
	end
	local rom_base = 0
	if domain ~= 0xffffffff then
		if *cart_select & 1 ~= domain then
			return nil, 'Frame cartridge is not mapped on the data bus.'
		end
		rom_base = 0x10000000
	end
	return rom_base, function_address, pc
end

function frame.list(frame_index)
	local base<const>, address<const>, pc<const> = suspension(frame_index)
	if base == nil then
		return nil, address
	end
	return scopes.list(base, address, pc)
end

function frame.resolve(frame_index, inline_depth)
	local base<const>, address<const>, pc<const> = suspension(frame_index)
	if base == nil then
		return nil, address
	end
	return scopes.resolve(base, address, pc, inline_depth)
end

function frame.open(frame_index, names, owner_frame)
	local scope<const> = lifetimes.open(running(), owner_frame)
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
				return captures.read(capture_owner(thread, frame_index, location.index), location.index)
			end
			return get_register(thread, frame_index, location.index)
		end,
		write = function(location, value)
			local thread<const> = scope.thread
			if thread == nil then
				raise('Selected frame evaluation has ended.')
			end
			if location.upvalue then
				captures.write(capture_owner(thread, frame_index, location.index), location.index, value)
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
