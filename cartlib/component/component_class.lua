local component_class<const> = {}
local class_chain_by_class<const> = {}

-- Component module tables are the runtime class identities. Cache each static
-- inheritance chain once so structural indexes never rediscover it per frame.
function component_class.chain(component_class)
	local chain<const> = class_chain_by_class[component_class]
	if chain then
		return chain
	end
	local created<const> = {}
	local class = component_class
	while class ~= nil do
		created[#created + 1] = class
		local class_metatable<const> = getmetatable(class)
		class = class_metatable and class_metatable.__index
	end
	class_chain_by_class[component_class] = created
	return created
end

-- Class membership follows the component's own metatable chain; owners keep
-- one component list instead of a per-class index.
function component_class.is_instance(component, ancestor)
	local chain<const> = component_class.chain(getmetatable(component))
	for index = 1, #chain do
		if chain[index] == ancestor then
			return true
		end
	end
	return false
end

return component_class
