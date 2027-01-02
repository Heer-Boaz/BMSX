#pragma once

#include "common/primitives.h"
#include <algorithm>

namespace bmsx {

class HostMenuCanvas;
class HostUiInput;

// One line of the menu. Up and down go from row to row; what left, right and A do is the row's own.
class HostMenuRow {
public:
	const i32 height;
	i32 column = 0;
	explicit HostMenuRow(i32 height) : height(height) {}
	virtual ~HostMenuRow() = default;
	virtual i32 columns() const { return 1; }

	// The player comes from the row next to it, where they were in a column.
	virtual void enter(i32 column) { this->column = std::min(column, columns() - 1); }
	virtual void move(i32 step) { column = (column + step + columns()) % columns(); }
	virtual void press() {}
	// The mouse is over something that it can press.
	virtual void point(i32 column) { this->column = column; }
	// Pressed and let go in the same place.
	virtual void click(i32 column) {
		this->column = column;
		press();
	}
	virtual void pointerPressed(i32, i32) {}
	// While it stays down, wherever it goes.
	virtual void pointerMoved(i32) {}
	// Every frame while the player is on this row, before anything else they do there. `held`: A, or the pointer on what it pressed, is down.
	virtual void tick(const HostUiInput&, f64, bool) {}
	// The rest of the menu is back around a row that stood alone.
	virtual void soloEnded() {}
	// Draws in this width, and marks what the pointer can press.
	virtual void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) = 0;
};

} // namespace bmsx
