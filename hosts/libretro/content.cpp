#include "content.h"

#include "cartridge_media.h"
#include "mem_snapshot.h"
#include "spec/bmsx/model.h"

#include <exception>
#include <utility>
#if defined(__GLIBC__)
#include <malloc.h>
#endif

namespace bmsx {
namespace {

constexpr const char* kSystemRomName = "bmsx-bios.rom";

std::optional<CartridgeCardMedia> makeCartridgeMedia(const std::optional<CartridgePackage>& package) {
	if (!package) return std::nullopt;
	return cartridgeMediaFromPackage(*package);
}

} // namespace

LibretroContent::LibretroContent(
	GuestSpace&& space,
	RomImage loadedSystemRomImage,
	std::optional<CartridgePackage> loadedCartridgePackage,
	InputControllerInputSource& input
)
	: systemRomImage(loadedSystemRomImage)
	, cartridgePackage(std::move(loadedCartridgePackage))
	, runtime(
		RuntimeOptions{
			{std::move(space), systemRomImage.bytes, makeCartridgeMedia(cartridgePackage)},
			PSX_MACHINE_SPEC,
		},
		input)
{
	runtime.resetForSystemBoot();
	runtime.boot();
}

std::unique_ptr<LibretroContent> loadLibretroContent(
	std::string_view systemDirectory,
	const std::string& cartridgePath,
	InputControllerInputSource& input,
	const retro_log_callback& logging
) {
	try {
		if (systemDirectory.empty()) {
			logging.log(
				RETRO_LOG_ERROR,
				"[BMSX] Frontend did not provide a system directory\n");
			return {};
		}
		std::string path(systemDirectory);
		const char last = path.back();
		if (last != '/' && last != '\\') {
			path.push_back('/');
		}
		path.append(kSystemRomName);
		GuestSpace space;
		const auto bios = space.mapRom(SYSTEM_ROM_BASE, path);
		const RomImage systemRomImage = parseSystemRomImage(bios.data(), bios.size());
#if defined(__GLIBC__)
		malloc_trim(0);
#endif
		logging.log(
			RETRO_LOG_INFO,
			"[BMSX] System ROM loaded from: %s\n",
			path.c_str());

		std::optional<CartridgePackage> cartridgePackage;
		const std::string beforeLoad = memSnapshotLine("libretro:before_loadRom");
		if (!beforeLoad.empty()) logging.log(RETRO_LOG_INFO, "%s\n", beforeLoad.c_str());
		if (!cartridgePath.empty()) {
			const auto bytes = space.mapRom(CART_ROM_BASE, cartridgePath);
			cartridgePackage = parseCartridgePackage(bytes.data(), bytes.size());
		}
#if defined(__GLIBC__)
		malloc_trim(0);
#endif
		const std::string afterLoad = memSnapshotLine("libretro:after_loadRom");
		if (!afterLoad.empty()) logging.log(RETRO_LOG_INFO, "%s\n", afterLoad.c_str());
		logging.log(RETRO_LOG_INFO, "Cartridge package admitted\n");
		return std::unique_ptr<LibretroContent>(new LibretroContent(
			std::move(space),
			systemRomImage,
			std::move(cartridgePackage),
			input));
	} catch (const std::exception& error) {
		logging.log(
			RETRO_LOG_ERROR,
			"[BMSX] Cannot load ROM set (BIOS and cartridge media): %s\n",
			error.what());
		return {};
	}
}

} // namespace bmsx
