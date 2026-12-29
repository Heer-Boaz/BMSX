#pragma once

#include "common/primitives.h"
#include <array>

namespace bmsx {

// What the keys that can play a button are called, by HID usage. The others, without a name, belong to the host.
inline constexpr std::array<const char*, 232> KEY_NAMES = [] {
	std::array<const char*, 232> names{};
	size_t usage = 4;
	for (const char* name : {
		"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
		"1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "ENTER", "ESC", "BKSP", "TAB", "SPACE", "-", "=", "[", "]", "\\"}) names[usage++] = name;
	usage = 51;
	for (const char* name : {";", "'", "`", ",", ".", "/", "CAPS"}) names[usage++] = name;
	names[70] = "PRSCR";
	usage = 72;
	for (const char* name : {
		"PAUSE", "INS", "HOME", "PGUP", "DEL", "END", "PGDN", "→", "←", "↓", "↑",
		"NUM", "NUM /", "NUM *", "NUM -", "NUM +", "NUM E",
		"NUM 1", "NUM 2", "NUM 3", "NUM 4", "NUM 5", "NUM 6", "NUM 7", "NUM 8", "NUM 9", "NUM 0", "NUM .", "\\", "MENU"}) names[usage++] = name;
	names[103] = "NUM =";
	names[135] = "RO";
	names[137] = "YEN";
	usage = 224;
	for (const char* name : {"LCTRL", "LSHFT", "LALT", "LMETA", "RCTRL", "RSHFT", "RALT", "RMETA"}) names[usage++] = name;
	return names;
}();

} // namespace bmsx
