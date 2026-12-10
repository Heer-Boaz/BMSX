#include "content.h"

#include "cartridge_media.h"
#include "common/endian.h"
#include "mem_snapshot.h"
#include "spec/bmsx/model.h"

#include <cstring>
#include <exception>
#include <utility>
#if defined(__GLIBC__)
#include <malloc.h>
#endif

#define XXH_INLINE_ALL
#include "../../third_party/xxhash/xxhash.h"

namespace bmsx {
namespace {

constexpr const char* kReleaseSystemRomName = "bmsx-bios.rom";

std::optional<CartridgeCardMedia> makeCartridgeMedia(const std::optional<CartridgePackage>& package) {
	if (!package) return std::nullopt;
	return cartridgeMediaFromPackage(*package);
}

} // namespace

LibretroContent::LibretroContent(
	MmapFile&& systemRomFile,
	RomImage loadedSystemRomImage,
	MmapFile&& cartridgePackageFile,
	std::optional<CartridgePackage> loadedCartridgePackage,
	InputControllerInputSource& input
)
	: m_systemRomFile(std::move(systemRomFile))
	, m_cartridgePackageFile(std::move(cartridgePackageFile))
	, systemRomImage(loadedSystemRomImage)
	, cartridgePackage(std::move(loadedCartridgePackage))
	, runtime(
		RuntimeOptions{
			systemRomImage.bytes,
			makeCartridgeMedia(cartridgePackage),
			PSX_MACHINE_SPEC,
		},
		input)
{
	runtime.resetForSystemBoot();
	runtime.boot();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	runtime.machine.cpu.prepareSystemNativeCode();
#endif
}

const LibretroMediaIdentity& LibretroContent::mediaIdentity() {
	// The mappings are immutable for the content lifetime. Touch all their
	// bytes only when the frontend first saves or loads an external state.
	if (!m_mediaIdentity) {
		XXH3_state_t hash;
		XXH3_INITSTATE(&hash);
		XXH3_128bits_reset(&hash);
		const auto append = [&](const MmapFile& file) {
			u8 size[sizeof(u32)];
			writeLE32(size, static_cast<u32>(file.size()));
			XXH3_128bits_update(&hash, size, sizeof(size));
			XXH3_128bits_update(&hash, file.data(), file.size());
		};
		append(m_systemRomFile);
		append(m_cartridgePackageFile);
		XXH128_canonical_t digest;
		XXH128_canonicalFromHash(&digest, XXH3_128bits_digest(&hash));
		auto& bytes = m_mediaIdentity.emplace();
		static_assert(std::tuple_size_v<LibretroMediaIdentity> == sizeof(digest.digest));
		std::memcpy(bytes.data(), digest.digest, bytes.size());
	}
	return *m_mediaIdentity;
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
		path.append(kReleaseSystemRomName);
		MmapFile mapped;
		if (!mapped.open(path)) {
			logging.log(
				RETRO_LOG_ERROR,
				"[BMSX] Failed to load system ROM: %s\n",
				path.c_str());
			return {};
		}
		const RomImage systemRomImage = parseSystemRomImage(
			mapped.data(),
			mapped.size());
#if defined(__GLIBC__)
		malloc_trim(0);
#endif
		logging.log(
			RETRO_LOG_INFO,
			"[BMSX] System ROM loaded from: %s\n",
			path.c_str());

		MmapFile cartridgePackageFile;
		std::optional<CartridgePackage> cartridgePackage;
		const std::string beforeLoad = memSnapshotLine("libretro:before_loadRom");
		if (!beforeLoad.empty()) logging.log(RETRO_LOG_INFO, "%s\n", beforeLoad.c_str());
		if (!cartridgePath.empty()) {
			if (!cartridgePackageFile.open(cartridgePath)) {
				logging.log(RETRO_LOG_ERROR, "Failed to map the cartridge\n");
				return {};
			}
			cartridgePackage = parseCartridgePackage(cartridgePackageFile.data(), cartridgePackageFile.size());
		}
#if defined(__GLIBC__)
		malloc_trim(0);
#endif
		const std::string afterLoad = memSnapshotLine("libretro:after_loadRom");
		if (!afterLoad.empty()) logging.log(RETRO_LOG_INFO, "%s\n", afterLoad.c_str());
		logging.log(RETRO_LOG_INFO, "Cartridge package admitted\n");
		return std::unique_ptr<LibretroContent>(new LibretroContent(
			std::move(mapped),
			systemRomImage,
			std::move(cartridgePackageFile),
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
