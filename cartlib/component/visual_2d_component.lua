-- Visual placement is object-world * attachment-local * presentation-local.
-- Identity inputs live on the class. A visual only stores authored or edited
-- channels and the corresponding parts of their product. World coefficients
-- remain directly readable by draw batches and the suspended inspector.
local affine2<const> = require('cartlib/math/affine2')
local hierarchy<const> = require('cartlib/world/spatial_hierarchy')
local visual_component<const> = require('cartlib/component/visual_component')

local visual_2d_component<const> = {
	attachment_xx = 1, attachment_xy = 0, attachment_yx = 0, attachment_yy = 1,
	attachment_ox = 0, attachment_oy = 0,
	presentation_xx = 1, presentation_xy = 0, presentation_yx = 0, presentation_yy = 1,
	presentation_ox = 0, presentation_oy = 0,
	pivot = 0,
}
visual_2d_component.__index = visual_2d_component
setmetatable(visual_2d_component, { __index = visual_component })

local basis_dirty<const> = 1
local origin_dirty<const> = 2
local all_dirty<const> = basis_dirty | origin_dirty
local has_local_basis<const> = 4
local has_local_origin<const> = 8

function visual_2d_component.new(owner, configuration, id_local, defaults)
	local self<const>, input<const> = visual_component.new(owner, configuration, id_local, defaults)
	setmetatable(self, visual_2d_component)
	if owner._family ~= affine2 then
		error('2D visual requires its owner\'s Object2D')
	end
	self._pose_flags = 0
	local attachment<const> = input.attachment_affine or (defaults and defaults.attachment_affine)
	if attachment then
		self:set_attachment_affine(attachment[1], attachment[2], attachment[3], attachment[4], attachment[5], attachment[6])
	end
	local presentation<const> = input.presentation_affine or (defaults and defaults.presentation_affine)
	if presentation then
		self:set_presentation_affine(presentation[1], presentation[2], presentation[3], presentation[4], presentation[5], presentation[6])
	end
	self.wxx = 0
	self.wxy = 0
	self.wyx = 0
	self.wyy = 0
	self.wox = 0
	self.woy = 0
	self._owner_basis_revision = -1
	self._owner_origin_revision = -1
	self._visual_basis_revision = 0
	self._translation_only = false
	return self, input
end

function visual_2d_component:set_attachment_affine(xx, xy, yx, yy, ox, oy)
	self.attachment_xx = xx
	self.attachment_xy = xy
	self.attachment_yx = yx
	self.attachment_yy = yy
	self.attachment_ox = ox
	self.attachment_oy = oy
	self._pose_flags = self._pose_flags | all_dirty
	return self
end

function visual_2d_component:set_attachment_basis(xx, xy, yx, yy)
	self.attachment_xx = xx
	self.attachment_xy = xy
	self.attachment_yx = yx
	self.attachment_yy = yy
	self._pose_flags = self._pose_flags | all_dirty
	return self
end

function visual_2d_component:set_attachment_origin(x, y)
	self.attachment_ox = x
	self.attachment_oy = y
	self._pose_flags = self._pose_flags | origin_dirty
	return self
end

function visual_2d_component:set_presentation_affine(xx, xy, yx, yy, ox, oy)
	self.presentation_xx = xx
	self.presentation_xy = xy
	self.presentation_yx = yx
	self.presentation_yy = yy
	self.presentation_ox = ox
	self.presentation_oy = oy
	self._pose_flags = self._pose_flags | all_dirty
	return self
end

function visual_2d_component:set_presentation_basis(xx, xy, yx, yy)
	self.presentation_xx = xx
	self.presentation_xy = xy
	self.presentation_yx = yx
	self.presentation_yy = yy
	self._pose_flags = self._pose_flags | all_dirty
	return self
end

function visual_2d_component:set_presentation_origin(x, y)
	self.presentation_ox = x
	self.presentation_oy = y
	self._pose_flags = self._pose_flags | origin_dirty
	return self
end

-- The point of the drawn image that sits on the visual's origin, as its record
-- packs it: x in the low half, y in the high half.
function visual_2d_component:set_pivot(pivot)
	if self.pivot == pivot then return end
	self.pivot = pivot
	self._pose_flags = self._pose_flags | origin_dirty
end

-- One call per geometry batch. Own edits rebuild the retained local product;
-- owner revisions then select basis/origin work independently. A clean read
-- performs no composition, and ordinary translation never rebuilds a basis.
function visual_2d_component:resolve_pose()
	local spatial<const> = self.owner
	hierarchy.resolve(spatial)
	local flags = self._pose_flags
	local owner_basis<const> = spatial._basis_revision
	local owner_origin<const> = spatial._origin_revision
	local owner_basis_changed<const> = owner_basis ~= self._owner_basis_revision
	local basis_changed<const> = owner_basis_changed or (flags & basis_dirty) ~= 0
	local origin_changed<const> = owner_basis_changed or owner_origin ~= self._owner_origin_revision
		or (flags & origin_dirty) ~= 0
	if not basis_changed and not origin_changed then return self end
	if (flags & all_dirty) ~= 0 then
		local axx<const>, axy<const> = self.attachment_xx, self.attachment_xy
		local ayx<const>, ayy<const> = self.attachment_yx, self.attachment_yy
		if (flags & basis_dirty) ~= 0 then
			flags = flags | has_local_basis
			local pxx<const>, pxy<const> = self.presentation_xx, self.presentation_xy
			local pyx<const>, pyy<const> = self.presentation_yx, self.presentation_yy
			self._local_xx = axx * pxx + ayx * pxy
			self._local_xy = axy * pxx + ayy * pxy
			self._local_yx = axx * pyx + ayx * pyy
			self._local_yy = axy * pyx + ayy * pyy
		end
		if (flags & origin_dirty) ~= 0 then
			flags = flags | has_local_origin
			local px<const>, py<const> = self.presentation_ox, self.presentation_oy
			self._local_ox = axx * px + ayx * py + self.attachment_ox
			self._local_oy = axy * px + ayy * py + self.attachment_oy
			local pivot<const> = self.pivot
			if pivot ~= 0 then
				local x<const>, y<const> = pivot & 0xffff, pivot >> 16
				if (flags & has_local_basis) ~= 0 then
					self._local_ox = self._local_ox - self._local_xx * x - self._local_yx * y
					self._local_oy = self._local_oy - self._local_xy * x - self._local_yy * y
				else
					self._local_ox = self._local_ox - x
					self._local_oy = self._local_oy - y
				end
			end
		end
		self._pose_flags = flags & ~all_dirty
	end
	local xx<const>, xy<const> = spatial.wxx, spatial.wxy
	local yx<const>, yy<const> = spatial.wyx, spatial.wyy
	if basis_changed then
		local wxx, wxy, wyx, wyy = xx, xy, yx, yy
		if (flags & has_local_basis) ~= 0 then
			local lxx<const>, lxy<const> = self._local_xx, self._local_xy
			local lyx<const>, lyy<const> = self._local_yx, self._local_yy
			wxx = xx * lxx + yx * lxy
			wxy = xy * lxx + yy * lxy
			wyx = xx * lyx + yx * lyy
			wyy = xy * lyx + yy * lyy
		end
		self.wxx = wxx
		self.wxy = wxy
		self.wyx = wyx
		self.wyy = wyy
		self._translation_only = wxx == 1 and wxy == 0 and wyx == 0 and wyy == 1
		self._visual_basis_revision = self._visual_basis_revision + 1
	end
	if origin_changed then
		if (flags & has_local_origin) ~= 0 then
			local ox<const>, oy<const> = self._local_ox, self._local_oy
			self.wox = xx * ox + yx * oy + spatial.wox
			self.woy = xy * ox + yy * oy + spatial.woy
		else
			self.wox, self.woy = spatial.wox, spatial.woy
		end
	end
	self._owner_basis_revision = owner_basis
	self._owner_origin_revision = owner_origin
	return self
end

local origin_fields<const> = { 'ox', 'oy' }
local basis_fields<const> = { 'xx', 'xy', 'yx', 'yy' }
local affine_fields<const> = { 'xx', 'xy', 'yx', 'yy', 'ox', 'oy' }
visual_2d_component.timeline_channels = {
	protected = {
		order = true, presentation_order = true,
		attachment_xx = true, attachment_xy = true, attachment_yx = true, attachment_yy = true,
		attachment_ox = true, attachment_oy = true,
		presentation_xx = true, presentation_xy = true, presentation_yx = true, presentation_yy = true,
		presentation_ox = true, presentation_oy = true,
		pivot = true,
		_local_xx = true, _local_xy = true, _local_yx = true, _local_yy = true,
		_local_ox = true, _local_oy = true,
		wxx = true, wxy = true, wyx = true, wyy = true, wox = true, woy = true,
		_pose_flags = true, spatial = true,
		_owner_basis_revision = true, _owner_origin_revision = true,
		_visual_basis_revision = true,
		_translation_only = true,
	},
	properties = visual_component.timeline_channels.properties,
	groups = {
		attachment_affine2 = { fields = affine_fields,
			members = { 'attachment_xx', 'attachment_xy', 'attachment_yx', 'attachment_yy', 'attachment_ox', 'attachment_oy' },
			write = visual_2d_component.set_attachment_affine, phase = 'presentation' },
		attachment_basis2 = { fields = basis_fields,
			members = { 'attachment_xx', 'attachment_xy', 'attachment_yx', 'attachment_yy' },
			write = visual_2d_component.set_attachment_basis, phase = 'presentation' },
		attachment_origin2 = { fields = origin_fields,
			members = { 'attachment_ox', 'attachment_oy' },
			write = visual_2d_component.set_attachment_origin, phase = 'presentation' },
		presentation_affine2 = { fields = affine_fields,
			members = { 'presentation_xx', 'presentation_xy', 'presentation_yx', 'presentation_yy', 'presentation_ox', 'presentation_oy' },
			write = visual_2d_component.set_presentation_affine, phase = 'presentation' },
		presentation_basis2 = { fields = basis_fields,
			members = { 'presentation_xx', 'presentation_xy', 'presentation_yx', 'presentation_yy' },
			write = visual_2d_component.set_presentation_basis, phase = 'presentation' },
		presentation_origin2 = { fields = origin_fields,
			members = { 'presentation_ox', 'presentation_oy' },
			write = visual_2d_component.set_presentation_origin, phase = 'presentation' },
	},
}

return visual_2d_component
