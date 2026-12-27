-- collision_2d.lua
-- What overlaps what, answered by GEO, and what a line comes across. The questions take a
-- shape and a place, so they answer for any place: where something was, is or may come to
-- stand. They know nothing of the world; overlap_2d_system and world_query_2d ask for what is
-- in it.

local collision_2d<const> = {}
local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')
local shape_geometry<const> = require('cartlib/collision/shape_geometry')

local geo_overlap_candidate_param0<const> = 0x00000001 | 0x00000000 | 0x00000000 | 0x00000000
local geo_overlap_full_pass_param0<const> = 0x00000003 | 0x00000004 | 0x00000000 | 0x00000000
local geo_pair_bytes<const> = 0x0000000c
local geo_result_bytes<const> = 0x00000024
local geo_summary_bytes<const> = 0x00000010
struct geo_overlap_instance
	shape: word
	tx: f32
	ty: f32
	layer: word
	mask: word
	-- Driver-private original input index. GEO consumes only the first 20
	-- bytes and advances by the published stride; no guest references live here.
	source_index: word
end
local geo_instance_bytes<const> = sizeof(geo_overlap_instance)
-- A cart supplies the BSS span that GEO overlap passes and pair queries stage
-- instances, pairs, contacts and the summary in; see use_workspace.
local workspace_base = 0
local workspace_end = 0

struct geo_overlap_pair
	instance_a: word
	instance_b: word
	meta: word
end

struct geo_overlap_result
	nx: f32
	ny: f32
	depth: f32
	px: f32
	py: f32
	piece_a: word
	piece_b: word
	feature_meta: word
	pair_meta: word
end

struct geo_overlap_summary
	result_count: word
	exact_pair_count: word
	broadphase_pair_count: word
	flags: word
end

struct geo_src_registers
	instance_base: word
	pair_base: word
	reserved: word
	result_base: word
	summary_base: word
	count: word
end

struct geo_param_registers
	param0: word
	param1: word
	stride0: word
	stride1: word
	stride2: word
end

bss geo_completion_irq_flags: word
local geo_fault_register<const>: *word = 0x08000060
local geo_cmd_register<const>: *word = 0x0800003c
local direct_query_contact<const> = {
	normal = { x = 0, y = 0 },
	depth = 0,
	point = { x = 0, y = 0 },
	piece_a = 0,
	piece_b = 0,
	feature_meta = 0,
}

local unpack_geo_fault<const> = function()
	local fault<const> = *geo_fault_register
	local fault_code<const> = (fault >> 0x00000010) & 0x0000ffff
	local fault_index<const> = fault & 0x0000ffff
	return fault, fault_code, fault_index
end

local raise_geo_fault<const> = function(label)
	local fault_u<const>, fault_code<const>, fault_index<const> = unpack_geo_fault()
	error(string.format('GEO %s failed (fault=%08Xh hex=%08Xh code=%04Xh index=%08Xh)', label, fault_u, fault_u, fault_code, fault_index))
end

-- Exact geometry belongs to the collider's retained cache or immutable asset.
-- The workspace holds only per-pass instance, candidate and result records.
local stage_geo_overlap_instance<const> = function(shape_ref, tx, ty, layer, mask, instance_addr, source_index)
	local instance<const>: *geo_overlap_instance = instance_addr
	instance->shape = shape_ref
	instance->tx = tx
	instance->ty = ty
	instance->layer = layer
	instance->mask = mask
	instance->source_index = source_index
end

local wait_for_geo_completion<const> = function(label)
	repeat
		await interrupt
	until *geo_completion_irq_flags ~= 0
	local geo_flags<const> = *geo_completion_irq_flags
	*geo_completion_irq_flags = 0
	if (geo_flags & irq_source.geo_error) ~= 0 then
		raise_geo_fault(label)
	end
end

local ensure_pair_contacts<const> = function(pair)
	local contact = pair.contact
	local contact_other = pair.contact_other
	if contact == nil then
		contact = {
			normal = { x = 0, y = 0 },
			depth = 0,
			point = { x = 0, y = 0 },
			piece_a = 0,
			piece_b = 0,
			feature_meta = 0,
		}
		contact_other = {
			normal = { x = 0, y = 0 },
			depth = 0,
			point = { x = 0, y = 0 },
			piece_a = 0,
			piece_b = 0,
			feature_meta = 0,
		}
		pair.contact = contact
		pair.contact_other = contact_other
	end
	return contact, contact_other
end

local decode_overlap_results<const> = function(colliders, instance_base, result_base, summary_base, pairs)
	local instances<const>: *geo_overlap_instance = instance_base
	local results<const>: *geo_overlap_result = result_base
	local summary<const>: *geo_overlap_summary = summary_base
	local result_count<const> = summary.result_count
	for i = 0, result_count - 1 do
		local pair_meta<const> = results[i].pair_meta
		local instance_a_index<const> = (pair_meta >> 0x00000010) & 0x0000ffff
		local instance_b_index<const> = pair_meta & 0x0000ffff
		local pair<const> = pairs:get(i + 1)
		local a<const> = colliders[instances[instance_a_index].source_index + 1]
		local b<const> = colliders[instances[instance_b_index].source_index + 1]
		pair.a = a
		pair.b = b
		local contact<const>, contact_other<const> = ensure_pair_contacts(pair)
		local normal_x<const> = results[i].nx
		local normal_y<const> = results[i].ny
		local depth<const> = results[i].depth
		local point_x<const> = results[i].px
		local point_y<const> = results[i].py
		local piece_a<const> = results[i].piece_a
		local piece_b<const> = results[i].piece_b
		local feature_meta<const> = results[i].feature_meta
		contact.normal.x = normal_x
		contact.normal.y = normal_y
		contact.depth = depth
		contact.point.x = point_x
		contact.point.y = point_y
		contact.piece_a = piece_a
		contact.piece_b = piece_b
		contact.feature_meta = feature_meta
		contact_other.normal.x = -normal_x
		contact_other.normal.y = -normal_y
		contact_other.depth = depth
		contact_other.point.x = point_x
		contact_other.point.y = point_y
		contact_other.piece_a = piece_b
		contact_other.piece_b = piece_a
		contact_other.feature_meta = feature_meta
	end
	return result_count
end

local submit_geo_overlap_candidate_batch<const> = function(instance_base, pair_base, result_base, summary_base, instance_count, pair_count)
	local src<const>: *geo_src_registers = 0x08000024
	local param<const>: *geo_param_registers = 0x08000048
	src->instance_base = instance_base
	src->pair_base = pair_base
	src->reserved = 0
	src->result_base = result_base
	src->summary_base = summary_base
	src->count = pair_count
	param->param0 = geo_overlap_candidate_param0
	param->param1 = pair_count
	param->stride0 = geo_instance_bytes
	param->stride1 = 0x0000000c
	param->stride2 = instance_count
	*geo_cmd_register = 0x00000022
	wait_for_geo_completion('overlap batch')
end

local submit_geo_overlap_full_pass<const> = function(instance_base, result_base, summary_base, instance_count, result_capacity)
	local src<const>: *geo_src_registers = 0x08000024
	local param<const>: *geo_param_registers = 0x08000048
	src->instance_base = instance_base
	src->pair_base = instance_base + instance_count * geo_instance_bytes
	src->reserved = 0
	src->result_base = result_base
	src->summary_base = summary_base
	src->count = instance_count
	param->param0 = geo_overlap_full_pass_param0
	param->param1 = result_capacity
	param->stride0 = geo_instance_bytes
	param->stride1 = 0
	param->stride2 = 0
	*geo_cmd_register = 0x00000022
end

local on_geo_irq<const> = function(source)
	*geo_completion_irq_flags = *geo_completion_irq_flags | source
end

local init_geo_irq<const> = function()
	irq.register(irq_source.geo_done, on_geo_irq)
	irq.register(irq_source.geo_error, on_geo_irq)
end
init_geo_irq()

-- GEO stages each pass's instances first; the remaining bytes bound the
-- contacts one pass can report before GEO raises RESULT_CAPACITY.
function collision_2d.use_workspace(base, byte_count)
	workspace_base = base
	workspace_end = base + byte_count
end

function collision_2d.collect_overlaps(colliders, collider_count, pairs)
	local instance_base<const> = workspace_base
	local instance_capacity<const> = (workspace_end - instance_base - geo_summary_bytes) // geo_instance_bytes
	local instance_count = 0
	for i = 1, collider_count do
		local collider<const> = colliders[i]
		local shape_ref<const> = collider:resolve_shape()
		if shape_ref ~= nil then
			if instance_count >= instance_capacity then error('GEO overlap workspace capacity exceeded') end
			stage_geo_overlap_instance(shape_ref, collider.wox, collider.woy, collider.layer, collider.mask,
				instance_base + instance_count * geo_instance_bytes, i - 1)
			instance_count = instance_count + 1
		end
	end
	if instance_count < 2 then return 0 end
	local instance_end<const> = instance_base + instance_count * geo_instance_bytes
	local max_pair_count<const> = (instance_count * (instance_count - 1)) // 2
	local result_base<const> = instance_end + ((instance_count + 31) >> 5) * 256
	if result_base + geo_summary_bytes > workspace_end then error('GEO overlap workspace capacity exceeded') end
	local workspace_result_capacity<const> = (workspace_end - result_base - geo_summary_bytes) // geo_result_bytes
	local result_capacity = max_pair_count
	if workspace_result_capacity < result_capacity then
		result_capacity = workspace_result_capacity
	end
	local summary_base<const> = result_base + result_capacity * geo_result_bytes
	submit_geo_overlap_full_pass(instance_base, result_base, summary_base, instance_count, result_capacity)
	wait_for_geo_completion('overlap full pass')
	return decode_overlap_results(colliders, instance_base, result_base, summary_base, pairs)
end

-- The first instance is the shape that is asked about, and each other one makes a pair with it.
local submit_candidates<const> = function(instance_base, count, result_base, summary_base)
	local pair_base<const> = instance_base + (count + 1) * geo_instance_bytes
	local pairs_of<const>: *geo_overlap_pair = pair_base
	for index = 0, count - 1 do
		pairs_of[index].instance_a = 0
		pairs_of[index].instance_b = index + 1
		pairs_of[index].meta = index + 1
	end
	submit_geo_overlap_candidate_batch(instance_base, pair_base, result_base, summary_base, count + 1, count)
end

-- Does `shape` at that place overlap the other one at its place? Gives the contact, or nil; the
-- next question fills the same record again. A shape is an address that GEO can read: of a
-- collider (`resolve_shape`) or of an image (`collision_shape.select`).
function collision_2d.overlap(shape, x, y, other, other_x, other_y)
	local instance_base<const> = workspace_base
	local result_base<const> = instance_base + geo_instance_bytes * 2 + geo_pair_bytes
	local summary_base<const> = result_base + geo_result_bytes
	if summary_base + geo_summary_bytes > workspace_end then error('GEO overlap workspace capacity exceeded') end
	stage_geo_overlap_instance(shape, x, y, 1, 1, instance_base, 0)
	stage_geo_overlap_instance(other, other_x, other_y, 1, 1, instance_base + geo_instance_bytes, 0)
	submit_candidates(instance_base, 1, result_base, summary_base)
	local summary<const>: *geo_overlap_summary = summary_base
	if summary.result_count == 0 then return nil end
	local result<const>: *geo_overlap_result = result_base
	local contact<const> = direct_query_contact
	contact.normal.x = result.nx
	contact.normal.y = result.ny
	contact.depth = result.depth
	contact.point.x = result.px
	contact.point.y = result.py
	contact.piece_a = result.piece_a
	contact.piece_b = result.piece_b
	contact.feature_meta = result.feature_meta
	return contact
end

-- Do two colliders that heed each other's layer overlap where they are now?
function collision_2d.collides(a, b)
	if (a.layer & b.mask) == 0 or (b.layer & a.mask) == 0 then return nil end
	local shape_a<const>, shape_b<const> = a:resolve_shape(), b:resolve_shape()
	if shape_a == nil or shape_b == nil then return nil end
	return collision_2d.overlap(shape_a, a.wox, a.woy, shape_b, b.wox, b.woy)
end

-- Fills `found` with those of `colliders` that are on one of `layers` and overlap `shape` at that
-- place, in the order of the list, and gives their number. All of them are one job for GEO.
function collision_2d.find_overlaps(shape, x, y, colliders, layers, found)
	local instance_base<const> = workspace_base
	local capacity<const> = (workspace_end - instance_base - geo_instance_bytes - geo_summary_bytes)
		// (geo_instance_bytes + geo_pair_bytes + geo_result_bytes)
	local count, found_count = 0, 0
	for index = 1, #colliders do
		local collider<const> = colliders[index]
		if (collider.layer & layers) ~= 0 then
			local candidate<const> = collider:resolve_shape()
			if candidate ~= nil then
				if count >= capacity then error('GEO overlap workspace capacity exceeded') end
				count = count + 1
				stage_geo_overlap_instance(candidate, collider.wox, collider.woy, 1, 1,
					instance_base + count * geo_instance_bytes, index)
			end
		end
	end
	if count > 0 then
		stage_geo_overlap_instance(shape, x, y, 1, 1, instance_base, 0)
		local result_base<const> = instance_base + (count + 1) * geo_instance_bytes + count * geo_pair_bytes
		local summary_base<const> = result_base + count * geo_result_bytes
		submit_candidates(instance_base, count, result_base, summary_base)
		local instances<const>: *geo_overlap_instance = instance_base
		local results<const>: *geo_overlap_result = result_base
		local summary<const>: *geo_overlap_summary = summary_base
		found_count = summary.result_count
		for index = 1, found_count do
			found[index] = colliders[instances[results[index - 1].pair_meta].source_index]
		end
	end
	for index = #found, found_count + 1, -1 do found[index] = nil end
	return found_count
end

-- How far does a line come before it goes into `shape` at that place? Gives the share of its length,
-- from 0 when it begins inside to nearly 1, or nil when it goes past or only touches the edge.
function collision_2d.trace_line(x0, y0, x1, y1, shape, x, y)
	return shape_geometry.trace_line(shape, x0 - x, y0 - y, x1 - x0, y1 - y0)
end

return collision_2d
