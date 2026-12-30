#pragma once

#include "confirm_dialog.h"
#include "saves.h"

namespace bmsx {

enum class HostSavesPurpose : u8 { Save, Load };
enum class HostSavesAction : u8 { Stay, Back, Save, Load };

// The pictures of the saves, to choose where to save or what to load.
class HostSavesView final {
public:
	explicit HostSavesView(const HostSaves& saves);
	void open(HostSavesPurpose purpose);
	// The way back from rewind to the present ends before a choice counts.
	HostSavesAction tickInput(HostUiInput& ui, bool ready);
	// Of HostSavesAction::Save and Load.
	size_t slot() const { return static_cast<size_t>(m_selected); }
	void update(const RectBounds& bounds, BFont& font, const HostUiInput& ui);
	Host2DCommandList frame() const { return {m_commandKinds.data(), m_commandRefs.data(), m_commandCount}; }

private:
	struct EmptySlot { RectRenderSubmission inside; GlyphRenderSubmission label; };
	// The panel and the title, the slots, SAVE or LOAD and BACK, and the dialog.
	static constexpr size_t CommandCapacity = 2 + HostSaves::SLOTS * 3 + HostMarkedButton::COMMANDS * 2 + HostConfirmDialog::COMMANDS;
	const HostSaves& m_saves;
	HostSavesPurpose m_purpose = HostSavesPurpose::Save;
	i32 m_selected = 0;
	i32 m_hovered = -1;
	bool m_asks = false;
	HostConfirmDialog m_dialog;
	RectRenderSubmission m_panel;
	GlyphRenderSubmission m_title;
	std::array<RectRenderSubmission, HostSaves::SLOTS> m_slots;
	std::array<EmptySlot, HostSaves::SLOTS> m_empty;
	std::array<HostBitmapRenderSubmission, HostSaves::SLOTS> m_pictures;
	HostMarkedButton m_accept{921.0f}, m_back{921.0f};
	std::array<Host2DKind, CommandCapacity> m_commandKinds;
	std::array<Host2DRef, CommandCapacity> m_commandRefs;
	size_t m_commandCount = 0;

	HostSavesAction choose();
	HostSavesAction action() const { return m_purpose == HostSavesPurpose::Save ? HostSavesAction::Save : HostSavesAction::Load; }
	// An empty slot has nothing to load.
	bool canChoose() const { return m_purpose == HostSavesPurpose::Save || m_saves.picture(slot()) != nullptr; }
	i32 targetAt(i32 x, i32 y) const;
	void queueSlot(size_t slot, i32 left, i32 top, BFont& font);
	void queue(const RectRenderSubmission& rect);
	void queue(const GlyphRenderSubmission& glyphs);
	void queue(const HostMarkedButton& button);
};

} // namespace bmsx
