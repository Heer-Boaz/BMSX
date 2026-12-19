local assets<const> = require('data')

return { kind = 'unit', tests = {
	documents_reach_the_cart_by_kind_and_id = function()
		local first<const> = assets.data_first
		local cards<const> = assets.groups.cards
		assert(first.text == 'audio:bell', 'a string that looks like a reference stays a string')
		assert(first.item == assets.data_other.item, 'a reference to a part of a document is that part')
		assert(first.item.spans[1] == first.item.spans[2], 'two references to one document are one table')
		assert(#first.values == 3 and first.values[2] == false and first.values[3] == 'café')
		assert(not pcall(function() first.item.spans[1] = nil end), 'documents are read-only')
		assert(#cards == 2 and cards[1].code ~= cards[2].code and cards[1].code + cards[2].code == 33, 'a group holds its documents')
	end,
} }
