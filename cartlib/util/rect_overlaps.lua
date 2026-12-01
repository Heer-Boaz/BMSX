module<const>
return function(ax: value, ay: value, aw: value, ah: value, bx: value, by: value, bw: value, bh: value): bool effects(alloc, callback, mmio, unsafe)
	return ax < (bx + bw) and (ax + aw) > bx and ay < (by + bh) and (ay + ah) > by
end
