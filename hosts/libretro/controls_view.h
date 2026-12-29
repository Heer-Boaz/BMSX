#pragma once

#include "input.h"
#include "marked_button.h"
#include <array>

namespace bmsx {

enum class HostControlsAction : u8 { Stay, Back, Buttons };

// A column for every player, with the devices that play for them. Every device works for itself: left and right move it, A opens its buttons.
class HostControlsView final {
public:
	explicit HostControlsView(LibretroInput& input);
	void open();
	HostControlsAction tickInput(HostUiInput& ui);
	// The device that was used last, whose buttons HostControlsAction::Buttons opens.
	u8 buttonsDevice() const { return m_lastDevice; }
	void update(const RectBounds& bounds, BFont& font, const HostUiInput& ui);
	Host2DCommandList frame() const { return {m_commandKinds.data(), m_commandRefs.data(), m_commandCount}; }

private:
	struct DeviceDrawing { HostImageRenderSubmission icon; GlyphRenderSubmission left, right; };
	static constexpr size_t PlayerCount = INPUT_CONTROLLER_PAD_COUNT;
	// The panel and the title, the columns, the devices with their arrows, and BUTTONS and BACK.
	static constexpr size_t CommandCapacity = 2 + PlayerCount * 2 + PLAYER_DEVICE_COUNT * 3 + HostMarkedButton::COMMANDS * 2;
	// The buttons of a device that is not there, or not seen yet: whatever is held then does nothing.
	static constexpr u32 AllButtons = ~0u;
	LibretroInput& m_input;
	i32 m_hovered = -1;
	// The pointer took the device to another player, so its release is no click.
	bool m_dragged = false;
	u8 m_lastDevice = PLAYER_DEVICE_KEYBOARD;
	std::array<u32, PLAYER_DEVICE_COUNT> m_held;
	RectRenderSubmission m_panel;
	GlyphRenderSubmission m_title;
	std::array<RectRenderSubmission, PlayerCount> m_columns;
	std::array<GlyphRenderSubmission, PlayerCount> m_players;
	std::array<DeviceDrawing, PLAYER_DEVICE_COUNT> m_devices;
	HostMarkedButton m_buttons{921.0f}, m_back{921.0f};
	i32 m_devicesTop = 0;
	std::array<Host2DKind, CommandCapacity> m_commandKinds;
	std::array<Host2DRef, CommandCapacity> m_commandRefs;
	size_t m_commandCount = 0;

	void tickDevices(const HostUiInput& ui);
	u32 deviceButtons(u8 device, const HostUiInput& ui) const;
	bool move(u8 device, i32 player);
	i32 playerAt(i32 x) const;
	i32 targetAt(i32 x, i32 y) const;
	void queueDevice(u8 device, i32 row, i32 left, BFont& font);
	void queue(const RectRenderSubmission& rect);
	void queue(const GlyphRenderSubmission& glyphs);
	void queue(const HostImageRenderSubmission& image);
	void queue(const HostMarkedButton& button);
};

} // namespace bmsx
