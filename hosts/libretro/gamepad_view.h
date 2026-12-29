#pragma once

#include "gamepad_remap.h"
#include "keyboard_remap.h"
#include "render/host_overlay/commands.h"
#include "render/shared/bitmap_font.h"
#include "render/shared/submissions.h"
#include <array>

namespace bmsx {

struct PadShape;
struct PadButton;
struct Callout;

class PadButtonDrawing final {
public:
	// Takes the layers z and z + 1.
	explicit PadButtonDrawing(f32 z);
	HostImageRenderSubmission image;
	GlyphRenderSubmission label;
	// Around the middle x, y.
	void layout(const PadButton& button, const PadShape& shape, i32 x, i32 y, BFont& font, bool held);
};

// A key as a cap with its name.
class KeyDrawing final {
public:
	KeyDrawing();
	RectRenderSubmission border, rect;
	GlyphRenderSubmission label;
	// In the column of the callout. Returns where its line to the gamepad starts.
	i32 layout(const char* name, const Callout& callout, i32 left, i32 top, BFont& font, bool held, u32 borderColor);
};

class TextButton final {
public:
	static constexpr i32 HEIGHT = 15;
	RectRenderSubmission rect;
	GlyphRenderSubmission label;
	// Takes the layers z and z + 1.
	TextButton(f32 z, std::string_view text);
	i32 width(BFont& font) const;
	void layout(i32 left, i32 top, BFont& font, bool selected);
};

// The SNES gamepad, with next to each button what it does in the game. A dialog lets the button do something else.
// For the keyboard it is the gamepad that the keys play, with next to each button its key.
// Other gamepads have no page here: RetroArch, where they are used, changes their buttons itself.
class HostGamepadView final {
public:
	static constexpr size_t ButtonCount = 12;
	HostGamepadView();
	void open(GamepadRemap& remap);
	void open(KeyboardRemap& remap);
	// The dialog waits for a key.
	bool asksKey() const { return m_choice >= 0 && m_keyboard != nullptr; }
	void move(i32 stepX, i32 stepY);
	// A target of targetAt.
	void select(i32 target);
	// Does what the selection says. False leaves the page.
	bool activate();
	// Gives the button the key that the dialog waits for.
	void assignKey(u8 usage);
	// Closes the dialog. False leaves the page.
	bool goBack();
	// What can be selected there, or -1.
	i32 targetAt(i32 x, i32 y) const;
	// `held` are the buttons that are down on the device.
	void update(const RectBounds& bounds, BFont& font, BFont& nameFont, u32 held);
	Host2DCommandList frame() const { return {m_commandKinds.data(), m_commandRefs.data(), m_commandCount}; }

private:
	// Panel, title, body, names, RESET and BACK and the selection; per button its line, itself, its action and the ring or its key; the dialog.
	static constexpr size_t CommandCapacity = 14 + ButtonCount * 6 + 7 + ButtonCount * 2;
	// Whose buttons the page shows: one of the two.
	GamepadRemap* m_gamepad = nullptr;
	KeyboardRemap* m_keyboard = nullptr;
	// An index in kPlaces.
	i32 m_selected = 0;
	// An index in kChoicePlaces, or -1 while the dialog is closed. The keyboard's dialog only has CANCEL.
	i32 m_choice = -1;
	RectRenderSubmission m_panel, m_hub, m_dialogBorder, m_dialogPanel;
	GlyphRenderSubmission m_title, m_dialogTitle, m_choiceName;
	std::array<HostImageRenderSubmission, 2> m_halves;
	HostImageRenderSubmission m_disc;
	std::array<GlyphRenderSubmission, 2> m_names;
	std::array<PolyRenderSubmission, ButtonCount> m_lines;
	std::vector<PadButtonDrawing> m_buttons, m_actions, m_choices;
	std::array<KeyDrawing, ButtonCount> m_keys;
	// Around what a changed button does.
	std::array<HostImageRenderSubmission, ButtonCount> m_changedRings;
	HostImageRenderSubmission m_selectedRing, m_selectedActionRing, m_choiceRing;
	TextButton m_reset, m_back, m_cancel;
	std::array<Host2DKind, CommandCapacity> m_commandKinds;
	std::array<Host2DRef, CommandCapacity> m_commandRefs;
	size_t m_commandCount = 0;

	void open(const char* title);
	void queueDialog(const RectBounds& bounds, BFont& font, const PadButton& button);
	void queue(const RectRenderSubmission& rect);
	void queue(const GlyphRenderSubmission& glyphs);
	void queue(const HostImageRenderSubmission& image);
	void queue(const PolyRenderSubmission& poly);
	void queue(const PadButtonDrawing& drawing);
	void queue(const KeyDrawing& key);
	void queue(const TextButton& button);
	void queueRing(HostImageRenderSubmission& image, const PadButton& button, const PadShape& shape, i32 x, i32 y, u32 color);
};

} // namespace bmsx
