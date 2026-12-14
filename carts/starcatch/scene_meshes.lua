module<const>
-- GTE VXY/VZ pairs: X, Y, Z, padding. Y points down; the ships face up.
-- Faces select three projected vertices and one palette command (all one-based).
local ship_vertex_count<const> = 8
rodata ship_vertices: i16[ship_vertex_count][4] = {
	{ 0, -14, -2, 0 }, { 12, 7, -2, 0 }, { 5, 5, -2, 0 }, { 0, 10, -2, 0 },
	{ -5, 5, -2, 0 }, { -12, 7, -2, 0 }, { 0, 1, -5, 0 }, { 0, 1, 4, 0 },
}
local ship_face_count<const> = 12
rodata ship_faces: u8[ship_face_count][4] = {
	{ 7, 1, 2, 4 }, { 7, 2, 3, 3 }, { 7, 3, 4, 2 }, { 7, 4, 5, 2 },
	{ 7, 5, 6, 3 }, { 7, 6, 1, 4 }, { 8, 2, 1, 1 }, { 8, 3, 2, 2 },
	{ 8, 4, 3, 1 }, { 8, 5, 4, 1 }, { 8, 6, 5, 2 }, { 8, 1, 6, 1 },
}
local head_vertex_count<const> = 6
rodata head_vertices: i16[head_vertex_count][4] = {
	{ 0, -5, 0, 0 }, { 4, 0, 0, 0 }, { 0, 5, 0, 0 }, { -4, 0, 0, 0 },
	{ 0, 0, -3, 0 }, { 0, 0, 3, 0 },
}
local head_face_count<const> = 8
rodata head_faces: u8[head_face_count][4] = {
	{ 5, 1, 2, 4 }, { 5, 2, 3, 3 }, { 5, 3, 4, 2 }, { 5, 4, 1, 3 },
	{ 6, 2, 1, 1 }, { 6, 3, 2, 2 }, { 6, 4, 3, 1 }, { 6, 1, 4, 2 },
}
local drone_vertex_count<const> = 8
rodata drone_vertices: i16[drone_vertex_count][4] = {
	{ -12, -7, -4, 0 }, { 12, -7, -4, 0 }, { 12, 7, -4, 0 }, { -12, 7, -4, 0 },
	{ -12, -7, 4, 0 }, { 12, -7, 4, 0 }, { 12, 7, 4, 0 }, { -12, 7, 4, 0 },
}
local drone_face_count<const> = 12
rodata drone_faces: u8[drone_face_count][4] = {
	{ 1, 2, 3, 3 }, { 1, 3, 4, 3 }, { 6, 5, 8, 1 }, { 6, 8, 7, 1 },
	{ 5, 1, 4, 2 }, { 5, 4, 8, 2 }, { 2, 6, 7, 2 }, { 2, 7, 3, 2 },
	{ 5, 6, 2, 4 }, { 5, 2, 1, 4 }, { 4, 3, 7, 1 }, { 4, 7, 8, 1 },
}

-- GP0 flat triangle command words, one per shade.
rodata cyan: word[4] = { 0x205e4619, 0x209c7f28, 0x20dbc755, 0x20eff5a5 }
rodata red: word[4] = { 0x2036174b, 0x2052319b, 0x207b62ed, 0x209ab4ff }
rodata gold: word[4] = { 0x20255176, 0x202f84bc, 0x2053ceff, 0x20a2f0ff }
rodata violet: word[4] = { 0x20522430, 0x209a5465, 0x20e393a8, 0x20ffd1e2 }
rodata jade: word[4] = { 0x20414917, 0x20788a29, 0x20b0dc64, 0x20e1ffb3 }

return {
	ship = { vertices = ship_vertices, vertex_count = ship_vertex_count,
		faces = ship_faces, face_count = ship_face_count },
	head = { vertices = head_vertices, vertex_count = head_vertex_count,
		faces = head_faces, face_count = head_face_count },
	drone = { vertices = drone_vertices, vertex_count = drone_vertex_count,
		faces = drone_faces, face_count = drone_face_count },
	cyan = cyan, red = red, gold = gold, violet = violet, jade = jade,
}
