#pragma once

#include "bmsx_libretro.h"
#include "machine/memory/guest_space.h"
#include "libretro_state.h"
#include "machine/devices/cartridge/contracts.h"
#include "machine/devices/input/contracts.h"
#include "machine/runtime/runtime.h"
#include "spec/rompack/image.h"

#include <memory>
#include <optional>
#include <string>
#include <string_view>

namespace bmsx {

class LibretroContent final {
private:
	std::optional<LibretroMediaIdentity> m_mediaIdentity;

public:
	RomImage systemRomImage;
	std::optional<CartridgePackage> cartridgePackage;
	Runtime runtime;

	const LibretroMediaIdentity& mediaIdentity();

private:
	LibretroContent(
		GuestSpace&& space,
		RomImage systemRomImage,
		std::optional<CartridgePackage> cartridgePackage,
		InputControllerInputSource& input);

	friend std::unique_ptr<LibretroContent> loadLibretroContent(
		std::string_view systemDirectory,
		const std::string& cartridgePath,
		InputControllerInputSource& input,
		const retro_log_callback& logging);
};

std::unique_ptr<LibretroContent> loadLibretroContent(
	std::string_view systemDirectory,
	const std::string& cartridgePath,
	InputControllerInputSource& input,
	const retro_log_callback& logging);

} // namespace bmsx
