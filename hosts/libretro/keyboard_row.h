#pragma once

#include "menu_row.h"

namespace bmsx {

class HostOverlayMenu;
class LibretroInput;

// Says how the on-screen keyboard opens without the menu.
class HostKeyboardRow final : public HostMenuRow {
public:
	HostKeyboardRow(HostOverlayMenu& overlay, const LibretroInput& input);
	void press() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	HostOverlayMenu& m_overlay;
	const LibretroInput& m_input;
};

} // namespace bmsx
