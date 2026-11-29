local running<const> = __bmsx_coroutine_running
local raise<const> = __bmsx_error
local frame_scopes<const> = require('debug/frame_scopes')
local entries<const> = require('bmsx/startup')
local fault<const> = require('kernel/fault_control')
local layout<const> = require('kernel/gc_runtime_layout')
local tags<const> = require('kernel/value_type')
local create_thread<const> = require('kernel/thread_create').create_from_value
local close_value<const> = require('kernel/coroutine_close').close_value
local yieldable<const> = require('kernel/coroutine_yieldable')

bss result_cell: value

local create<const> = function(entry)
	local address<const>, reason<const> = create_thread(blua32.payload(entry), blua32.tag(entry), cop0.event_cycles)
	local thread
	if reason == nil then
		local word<const>: *u32 = result_cell
		local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
		*word, *tag = address, tags.thread_tag
		local value<const>: *value = result_cell
		thread = *value
	end
	if reason ~= nil then blua32.svc_value(fault.raised, reason) end
	return thread
end

local status<const> = function(thread)
	if blua32.tag(thread) ~= tags.thread_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local record<const>: *stopped_thread = blua32.payload(thread)
	return record.status
end

local status_names<const> = { [0] = 'suspended', 'running', 'normal', 'suspended', 'dead', 'dead' }
local failed_status<const> = 5
local main_thread<const> = running()

local coroutine<const> = {}
coroutine.create = create
coroutine.resume = blua32.code_function(entries.coroutine_resume)
coroutine.yield = blua32.code_function(entries.coroutine_yield)
local resume<const> = coroutine.resume
function coroutine.status(thread) return status_names[status(thread)] end
function coroutine.running() return running() end
local close_thread<const> = function(thread)
	local ok<const>, error_word<const>, error_tag<const>, reason<const> = close_value(blua32.payload(thread), blua32.tag(thread))
	local message
	if not ok and reason == nil then
		local word<const>: *u32 = result_cell
		local tag<const>: *u8 = result_cell + layout.value_cell_tag_offset
		*word, *tag = error_word, error_tag
		local value<const>: *value = result_cell
		message = *value
	end
	if reason ~= nil then blua32.svc_value(fault.raised, reason) end
	frame_scopes.retire(thread, 0)
	if ok then return true end
	return false, message
end
coroutine.close = close_thread
function coroutine.isyieldable(...)
	local thread = ...
	if blua32.argument_count() == 0 then thread = running() end
	if thread == main_thread then return false end
	if blua32.tag(thread) ~= tags.thread_tag then
		blua32.svc_value(fault.raised, fault.invalid_argument)
		return
	end
	local allowed<const> = yieldable(blua32.payload(thread), entries.protected_handler)
	return allowed
end

local unwrap<const> = function(thread, ok, ...)
	if not ok then
		if status(thread) == failed_status then close_thread(thread) end
		raise((...))
	end
	return ...
end
function coroutine.wrap(fn)
	local thread<const> = create(fn)
	return function(...) return unwrap(thread, resume(thread, ...)) end
end
return coroutine
