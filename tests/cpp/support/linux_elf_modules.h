#pragma once

#include <filesystem>
#include <fstream>
#include <iomanip>
#include <link.h>
#include <stdexcept>

namespace bmsx::test {
inline void captureElfModules(const std::filesystem::path& directory, const char* executable) {
	std::ofstream output(directory / "elf-modules.json");
	struct Context { std::ostream& out; const char* executable; bool first = true; } context{output, executable};
	output << "{\"modules\":[";
	dl_iterate_phdr([](dl_phdr_info* info, size_t, void* opaque) {
		auto& state = *static_cast<Context*>(opaque);
		if (!state.first) state.out << ',';
		state.first = false;
		state.out << "{\"path\":" << std::quoted(info->dlpi_name[0] ? info->dlpi_name : state.executable)
			<< ",\"loadBias\":" << info->dlpi_addr << ",\"segments\":[";
		bool firstSegment = true;
		for (size_t index = 0; index < info->dlpi_phnum; ++index) {
			const auto& segment = info->dlpi_phdr[index];
			if (segment.p_type != PT_LOAD) continue;
			if (!firstSegment) state.out << ',';
			firstSegment = false;
			state.out << "{\"start\":" << info->dlpi_addr + segment.p_vaddr
				<< ",\"bytes\":" << segment.p_memsz << ",\"virtualAddress\":" << segment.p_vaddr
				<< ",\"fileOffset\":" << segment.p_offset << ",\"flags\":" << segment.p_flags << '}';
		}
		state.out << "]}";
		return 0;
	}, &context);
	output << "]}\n";
	if (!output) throw std::runtime_error("cannot write loaded ELF address map");
}
} // namespace bmsx::test
