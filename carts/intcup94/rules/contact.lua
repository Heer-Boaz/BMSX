module<const>
-- Contact outcomes, not controller buttons. The captain's sweep retains the
-- recipient's incoming heading; the low nibble is the World actor's hit kind.
return { captain_sweep = 5, knockdown = 8, knock_back = 9, thrown = 10, shoved = 11,
	keep_facing = 0x8000, kind_mask = 0x0f }
