local theme<const> = require('theme')
local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')

local apply<const> = function(background, id)
	-- Combat can evict a hidden background, even if the story resumes on
	-- the same image. A visible image was already admitted at the swap.
	if id == nil or (background.owner.visible and background.imgid == id) then
		return
	end
	-- Loading the next atlas can evict the visible one. Admit it at the image swap.
	atlas.load(image.atlas_id(id))
	background:set_imgid(id)
end

local show<const> = function(background, id)
	apply(background, id)
	background.owner.visible = true
	background.color = theme.white
end

return { apply = apply, show = show }
