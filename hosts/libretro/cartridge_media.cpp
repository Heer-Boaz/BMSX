#include "cartridge_media.h"
#include "rompack/blua32_type_relocation.h"

#include <type_traits>
#include <variant>

namespace bmsx {

CartridgeCardMedia cartridgeMediaFromPackage(const CartridgePackage& package, u32 slot) {
	CartridgeCardMedia media;
	for (const CartridgeDeviceConfig& device : package.manifest.hardware) {
		std::visit([&media, &package, slot](const auto& concrete) {
			using Config = std::remove_cvref_t<decltype(concrete)>;
			if constexpr (std::is_same_v<Config, CartridgeRomDeviceConfig>) {
				auto mounted = relocateBlua32RomTypeReferences(package.bytes, static_cast<ExecutionDomainId>(slot));
				media.rom = mounted.bytes;
				media.romOwner = std::move(mounted.storage);
			} else if constexpr (std::is_same_v<Config, CartridgeRamDeviceConfig>) {
				media.ramByteCount = concrete.bytes;
			} else {
				static_assert(std::is_same_v<Config, CartridgeMailboxDeviceConfig>);
				media.mailboxPresent = true;
			}
		}, device);
	}
	return media;
}

} // namespace bmsx
