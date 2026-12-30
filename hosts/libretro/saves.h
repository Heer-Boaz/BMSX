#pragma once

#include "bmsx_libretro.h"
#include "render/host_overlay/bitmap.h"
#include <array>
#include <span>

namespace bmsx {

// The saves of the loaded game: the whole machine in a slot, with a picture of the moment.
class HostSaves final {
public:
	static constexpr size_t SLOTS = BMSX_SAVE_SLOTS;
	static constexpr i32 PICTURE_WIDTH = 72;
	static constexpr i32 PICTURE_HEIGHT = 54;
	static constexpr size_t PICTURE_BYTES = static_cast<size_t>(PICTURE_WIDTH) * PICTURE_HEIGHT * 4u;

	explicit HostSaves(const BmsxSaveStorageInterface& storage) : m_storage(storage) {}
	// Another game has other saves.
	void readPictures();
	// Null for an empty slot.
	const HostBitmap* picture(size_t slot) const { return m_pictures[slot].image().pixels.empty() ? nullptr : &m_pictures[slot]; }
	// The save starts with room for the picture; the state follows it.
	bool write(size_t slot, const RgbaImage& frame, std::span<u8> save);
	bool read(size_t slot, std::span<u8> save) const { return m_storage.read(static_cast<unsigned>(slot), save.data(), save.size()); }

private:
	const BmsxSaveStorageInterface m_storage;
	std::array<HostBitmap, SLOTS> m_pictures;
};

} // namespace bmsx
