module<const>

local gte<const> = require('cartlib/gx/gte')
local round<const> = require('cartlib/gx/round')

local write_origin<const> = function(x, y, z)
	local control<const>: *word = gte.control
	control[5] = round(x)
	control[6] = round(y)
	control[7] = round(z)
end

-- Column-major Number affines become the GTE's row-major Q12 matrix and
-- integer translation here. Object/model composition remains unnarrowed until
-- this datapath boundary; representable overflow keeps the register bit rules.
local write_affine<const> = function(xx, xy, xz, yx, yy, yz, zx, zy, zz, ox, oy, oz)
	local control<const>: *word = gte.control
	control[0] = (round(xx * 4096) & 0xffff) | (round(yx * 4096) << 16)
	control[1] = (round(zx * 4096) & 0xffff) | (round(xy * 4096) << 16)
	control[2] = (round(yy * 4096) & 0xffff) | (round(zy * 4096) << 16)
	control[3] = (round(xz * 4096) & 0xffff) | (round(yz * 4096) << 16)
	control[4] = round(zz * 4096)
	write_origin(ox, oy, oz)
end

return { write_affine = write_affine, write_origin = write_origin }
