-- Studio's Outliner reads cartlib_spatial_topology_revision to notice parent
-- changes (studio/workbench/contrib/actor_lab/world_outliner.ts).
-- Spatial topology and read-through evaluation. Structural primitives commit
-- synchronously; the integrating World owns admission and mutation barriers.
local affine2<const> = require('cartlib/math/affine2')
local affine3<const> = require('cartlib/math/affine3')

local world_dirty<const> = 1
local local_basis<const> = 2
local local_origin<const> = 4
local parent_inputs<const> = 8
local all_dirty<const> = world_dirty | local_basis | local_origin | parent_inputs

local spatial<const> = {
	committed = 0,
	retired_target = 1,
	invalid_relationship = 2,
	singular_parent = 3,
}

-- One World, one forest. Resolution scratch grows to the admitted node count.
local scratch<const> = {}
local scratch_capacity = 0
local count = 0
-- Changes on parent attachment/detachment; Studio's Outliner keys on it.
bss cartlib_spatial_topology_revision: word

local admit<const> = function()
	count = count + 1
	if count > scratch_capacity then
		scratch[count] = false
		scratch_capacity = count
	end
end

function spatial.initialize2(node)
	node._family = affine2
	node.parent = nil
	node._retiring = false
	node._in_hierarchy = true
	node._flags = all_dirty
	node._basis_revision = 0
	node._origin_revision = 0
	node._parent_basis_revision = 0
	node._parent_origin_revision = 0
	node.wxx, node.wxy, node.wyx, node.wyy = 0, 0, 0, 0
	node.wox, node.woy = 0, 0
	admit()
	return node
end

function spatial.initialize3(node)
	node._family = affine3
	node.parent = nil
	node._retiring = false
	node._in_hierarchy = true
	node._flags = all_dirty
	node._basis_revision = 0
	node._origin_revision = 0
	node._parent_basis_revision = 0
	node._parent_origin_revision = 0
	node.wxx, node.wxy, node.wxz = 0, 0, 0
	node.wyx, node.wyy, node.wyz = 0, 0, 0
	node.wzx, node.wzy, node.wzz = 0, 0, 0
	node.wox, node.woy, node.woz = 0, 0, 0
	admit()
	return node
end

-- Every dirty node has only dirty descendants. Own local-write bits are set
-- before this walk, even when a previous write already dirtied the subtree.
local invalidate<const> = function(root)
	if (root._flags & world_dirty) ~= 0 then
		return
	end
	local node = root
	while true do
		if (node._flags & world_dirty) == 0 then
			node._flags = node._flags | world_dirty
			local first<const> = node._first_child
			if first ~= nil then
				node = first
				goto visit
			end
		end
		while node ~= root and node._next_sibling == nil do
			node = node.parent
		end
		if node == root then
			return
		end
		node = node._next_sibling
		::visit::
	end
end

function spatial.write_local2(node, xx, xy, yx, yy, ox, oy)
	node._semantic_flags = 0
	node.xx = xx
	node.xy = xy
	node.yx = yx
	node.yy = yy
	node.ox = ox
	node.oy = oy
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_local3(node, xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz)
	node._semantic_flags = 0
	node.xx = xx
	node.xy = xy
	node.xz = xz
	node.yx = yx
	node.yy = yy
	node.yz = yz
	node.zx = zx
	node.zy = zy
	node.zz = zz
	node.ox = ox
	node.oy = oy
	node.oz = oz
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_origin2(node, x, y)
	node.ox = x
	node.oy = y
	-- A clean, childless root already has world == local. Publish directly;
	-- the common flat-object path needs neither traversal nor a resolver call.
	if node.parent == nil and node._first_child == nil and node._flags == 0 then
		node.wox = x
		node.woy = y
		node._origin_revision = node._origin_revision + 1
		return true
	end
	node._flags = node._flags | local_origin
	invalidate(node)
	return true
end

function spatial.write_origin3(node, x, y, z)
	node.ox = x
	node.oy = y
	node.oz = z
	if node.parent == nil and node._first_child == nil and node._flags == 0 then
		node.wox = x
		node.woy = y
		node.woz = z
		node._origin_revision = node._origin_revision + 1
		return true
	end
	node._flags = node._flags | local_origin
	invalidate(node)
	return true
end

function spatial.resolve(target)
	if (target._flags & world_dirty) == 0 then
		return target
	end
	local evaluate<const> = target._family.evaluate
	local depth = 0
	local node = target
	while node ~= nil and (node._flags & world_dirty) ~= 0 do
		depth = depth + 1
		scratch[depth] = node
		node = node.parent
	end
	while depth > 0 do
		node = scratch[depth]
		scratch[depth] = false
		depth = depth - 1
		local flags<const> = node._flags
		local parent<const> = node.parent
		local basis_changed = (flags & (local_basis | parent_inputs)) ~= 0
		local origin_changed = (flags & (local_origin | parent_inputs)) ~= 0
		if parent ~= nil then
			local basis_revision<const> = parent._basis_revision
			local origin_revision<const> = parent._origin_revision
			local parent_basis_changed<const> = basis_revision ~= node._parent_basis_revision
			basis_changed = basis_changed or parent_basis_changed
			origin_changed = origin_changed or parent_basis_changed
				or origin_revision ~= node._parent_origin_revision
			node._parent_basis_revision = basis_revision
			node._parent_origin_revision = origin_revision
		end
		evaluate(node, parent, basis_changed, origin_changed)
		if basis_changed then
			node._basis_revision = node._basis_revision + 1
		end
		if origin_changed then
			node._origin_revision = node._origin_revision + 1
		end
		node._flags = 0
	end
	return target
end

function spatial.write_world_origin2(node, x, y)
	local parent<const> = node.parent
	if parent == nil then
		return spatial.write_origin2(node, x, y)
	end
	spatial.resolve(parent)
	if not affine2.origin_from_world(node, parent, x, y) then
		return false
	end
	node._flags = node._flags | local_origin
	invalidate(node)
	return true
end

function spatial.write_world_origin3(node, x, y, z)
	local parent<const> = node.parent
	if parent == nil then
		return spatial.write_origin3(node, x, y, z)
	end
	spatial.resolve(parent)
	if not affine3.origin_from_world(node, parent, x, y, z) then
		return false
	end
	node._flags = node._flags | local_origin
	invalidate(node)
	return true
end

function spatial.write_world2(node, xx, xy, yx, yy, ox, oy)
	local parent<const> = node.parent
	if parent ~= nil then
		spatial.resolve(parent)
	end
	if not affine2.from_world(node, parent, xx, xy, yx, yy, ox, oy) then
		return false
	end
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_world3(node, xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz)
	local parent<const> = node.parent
	if parent ~= nil then
		spatial.resolve(parent)
	end
	if not affine3.from_world(node, parent, xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz) then
		return false
	end
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_local_trs2(node, ox, oy, rotation, scale_x, scale_y, skew)
	affine2.write_trs(node, ox, oy, rotation, scale_x, scale_y, skew)
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_basis_trs2(node, rotation, scale_x, scale_y, skew)
	affine2.write_trs(node, node.ox, node.oy, rotation, scale_x, scale_y, skew)
	node._flags = node._flags | local_basis
	invalidate(node)
	return true
end

function spatial.write_world_trs2(node, ox, oy, rotation, scale_x, scale_y, skew)
	local xx<const>, xy<const>, yx<const>, yy<const> = affine2.trs(ox, oy, rotation, scale_x, scale_y, skew)
	return spatial.write_world2(node, xx, xy, yx, yy, ox, oy)
end

function spatial.write_local_trs3(node, ox, oy, oz, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	affine3.write_trs(node, ox, oy, oz, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	node._flags = node._flags | local_basis | local_origin
	invalidate(node)
	return true
end

function spatial.write_basis_trs3(node, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	affine3.write_trs(node, node.ox, node.oy, node.oz, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	node._flags = node._flags | local_basis
	invalidate(node)
	return true
end

function spatial.write_world_trs3(node, ox, oy, oz, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	local xx<const>, xy<const>, xz<const>, yx<const>, yy<const>, yz<const>, zx<const>, zy<const>, zz<const> =
		affine3.trs(ox, oy, oz, qx, qy, qz, qw, scale_x, scale_y, scale_z)
	return spatial.write_world3(node, xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz)
end

local unlink<const> = function(node)
	local parent<const> = node.parent
	local previous<const> = node._previous_sibling
	local next<const> = node._next_sibling
	if previous ~= nil then
		previous._next_sibling = next
	elseif parent ~= nil then
		parent._first_child = next
	end
	if next ~= nil then
		next._previous_sibling = previous
	elseif parent ~= nil then
		parent._last_child = previous
	end
	node.parent = nil
	node._previous_sibling = nil
	node._next_sibling = nil
	*cartlib_spatial_topology_revision = *cartlib_spatial_topology_revision + 1
end

-- The construction owner has already proved this relationship and supplies
-- an unlinked object. Dynamic reparenting reaches the same topology commit
-- only after its liveness, cycle and inverse-dependent work has succeeded.
function spatial.attach_local(node, parent)
	if parent ~= nil then
		local previous<const> = parent._last_child
		node.parent = parent
		node._previous_sibling = previous
		if previous ~= nil then
			previous._next_sibling = node
		else
			parent._first_child = node
		end
		parent._last_child = node
		*cartlib_spatial_topology_revision = *cartlib_spatial_topology_revision + 1
	end
	node._flags = node._flags | parent_inputs
	invalidate(node)
end

function spatial.reparent(node, parent, keep_world)
	if not node._in_hierarchy or node._retiring
	or (parent ~= nil and (not parent._in_hierarchy or parent._retiring)) then
		return spatial.retired_target
	end
	-- An unchanged relationship replaces neither geometry nor editing channels.
	-- In particular, it needs no inverse of an already singular parent.
	if parent == node.parent then return spatial.committed end
	if parent ~= nil then
		if parent._family ~= node._family then
			return spatial.invalid_relationship
		end
		local ancestor = parent
		while ancestor ~= nil do
			if ancestor == node then
				return spatial.invalid_relationship
			end
			ancestor = ancestor.parent
		end
	end
	if keep_world then
		spatial.resolve(node)
		if parent ~= nil then
			spatial.resolve(parent)
		end
		if not node._family.relative_world(node, parent) then
			return spatial.singular_parent
		end
	end
	unlink(node)
	-- Invalidate the moved subtree, independently of its new parent's state.
	-- Keep World has changed local authority; parent-input invalidation forces
	-- both parts for Keep Local as well.
	spatial.attach_local(node, parent)
	return spatial.committed
end

-- World marks its complete captured retirement set first, then runs each
-- phase across that set before entering any disposal callback. This preserves
-- surviving child poses from the old forest, independently of removal order.
function spatial.materialize_surviving_children(node)
	local child = node._first_child
	while child ~= nil do
		if not child._retiring then
			spatial.resolve(child)
		end
		child = child._next_sibling
	end
end

function spatial.detach_surviving_children(node)
	local child = node._first_child
	while child ~= nil do
		local next<const> = child._next_sibling
		if not child._retiring then
			-- Materialization already finished for every survivor. Copy its
			-- exact cached world pose; resolving here could observe earlier edits.
			child._family.relative_world(child, nil)
			unlink(child)
			child._flags = child._flags | parent_inputs
			invalidate(child)
		end
		child = next
	end
end

function spatial.retire(node)
	if node.parent ~= nil then node._family.relative_world(node, nil) end
	unlink(node)
	-- The complete retirement set was materialized before topology changes.
	-- Survivor detachment may have dirtied this node without changing its pose.
	node._flags = 0
	node._in_hierarchy = nil
	count = count - 1
end

function spatial.remove(node)
	if not node._in_hierarchy then
		return spatial.retired_target
	end
	node._retiring = true
	spatial.resolve(node)
	spatial.materialize_surviving_children(node)
	spatial.detach_surviving_children(node)
	spatial.retire(node)
	return spatial.committed
end

return spatial
