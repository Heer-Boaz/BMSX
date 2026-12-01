#include "rompack/tooling/blua32_symbols.h"
#include "common/serializer/binary_stream.h"

#include <algorithm>
#include <array>
#include <map>
#include <unordered_map>

namespace bmsx {
namespace {

// Paired with toolchain/ts/rompack/blua32_symbols_codec.ts. Symbol values are
// pooled nodes and exact PC runs, written directly into one measured buffer.
constexpr u32 SYMBOL_MAGIC = 0x4d595342; // BSYM
constexpr u32 SYMBOL_FORMAT = 1;

auto readScalarType(u32 word) -> std::optional<Blua32TypeRefKind> {
	if (word == 0) return std::nullopt;
	if (word != static_cast<u32>(Blua32TypeRefKind::U32)) throw BMSX_RUNTIME_ERROR("Invalid BLua32 symbol scalar type.");
	return Blua32TypeRefKind::U32;
}

struct SymbolWords {
	std::vector<u32> words;

	template<typename T, typename Write>
	void vector(const std::vector<T>& values, Write write) {
		words.push_back(static_cast<u32>(values.size()));
		for (const T& value : values) write(value);
	}

	template<typename T>
	void numbers(const std::vector<T>& values) {
		words.push_back(static_cast<u32>(values.size()));
		for (T value : values) words.push_back(static_cast<u32>(value));
	}

	template<class Sink>
	void write(Sink& sink) const {
		sink.varu32(static_cast<u32>(words.size()));
		for (u32 word : words) sink.vari32(std::bit_cast<i32>(word));
	}
};

class SymbolWordReader {
	BinaryReader& m_reader;
	size_t m_offset = 0;
	u32 m_length;

public:
	explicit SymbolWordReader(BinaryReader& reader) : m_reader(reader), m_length(reader.varu32()) {}

	auto position() const -> size_t { return m_offset; }
	auto length() const -> u32 { return m_length; }

	auto word() -> u32 {
		if (m_offset == m_length) throw std::runtime_error("Truncated BLua32 symbol word table.");
		++m_offset;
		return static_cast<u32>(m_reader.vari32());
	}

	template<typename Read>
	auto vector(Read read) {
		std::vector<decltype(read())> values;
		const u32 count = word();
		values.reserve(count);
		for (u32 index = 0; index < count; ++index) values.push_back(read());
		return values;
	}

	template<typename T = u32>
	auto numbers() -> std::vector<T> { return vector([&] { return static_cast<T>(word()); }); }
};

class SymbolTables {
	std::unordered_map<std::string, u32> m_textIds;
	std::map<std::array<u32, 5>, u32> m_rangeIds;
	std::map<std::vector<u32>, u32> m_chainIds;
	std::map<std::vector<u32>, u32> m_intervalIds;
	std::map<std::vector<i32>, u32> m_registerIds;
	std::unordered_map<const SourceRange*, u32> m_rangeIdentity;
	std::unordered_map<const std::vector<Blua32InlineCallSite>*, u32> m_chainIdentity;
	std::unordered_map<const std::vector<ProgramWordRange>*, u32> m_intervalIdentity;
	std::unordered_map<const std::vector<i32>*, u32> m_registerIdentity;
	std::map<std::vector<u32>, u32> m_valueIds;
	std::unordered_map<const std::vector<Blua32DebugValueRange>*, u32> m_valueIdentity;

public:
	std::vector<std::string> strings;
	SymbolWords ranges, chains, intervals, registers, values;

	u32 valueLocations(const Blua32DebugValueRanges& value) {
		const auto known = m_valueIdentity.find(value.get());
		if (known != m_valueIdentity.end()) return known->second;
		std::vector<u32> words;
		for (const auto& range : *value) {
			const auto& location = range.location;
			words.insert(words.end(), {range.start, range.end, static_cast<u32>(location.kind)});
			switch (location.kind) {
			case Blua32DebugValueKind::Constant: words.insert(words.end(), {location.tag, location.word}); break;
			case Blua32DebugValueKind::Scalar: words.insert(words.end(), {location.registerIndex, location.tag, static_cast<u32>(location.zeroIsNil)}); break;
			case Blua32DebugValueKind::Boolean: case Blua32DebugValueKind::Unsigned: words.push_back(location.registerIndex); break;
			case Blua32DebugValueKind::UnsignedConstant: words.push_back(location.word); break;
			case Blua32DebugValueKind::Pair: words.insert(words.end(), {location.registerIndex, location.tagRegisterIndex}); break;
			}
		}
		const auto [entry, inserted] = m_valueIds.try_emplace(std::move(words), static_cast<u32>(m_valueIds.size()));
		if (inserted) {
			values.words.push_back(static_cast<u32>(value->size()));
			values.words.insert(values.words.end(), entry->first.begin(), entry->first.end());
		}
		m_valueIdentity.emplace(value.get(), entry->second); return entry->second;
	}

	auto text(const std::string& value) -> u32 {
		const auto [entry, inserted] = m_textIds.try_emplace(value, static_cast<u32>(strings.size()));
		if (inserted) strings.emplace_back(value);
		return entry->second;
	}

	auto range(const Blua32SourceRange& value) -> u32 {
		if (!value) return 0;
		const auto known = m_rangeIdentity.find(value.get());
		if (known != m_rangeIdentity.end()) return known->second;
		const std::array<u32, 5> key{text(value->path), static_cast<u32>(value->start.line),
			static_cast<u32>(value->start.column), static_cast<u32>(value->end.line), static_cast<u32>(value->end.column)};
		const auto [entry, inserted] = m_rangeIds.try_emplace(key, static_cast<u32>(m_rangeIds.size() + 1));
		if (inserted) ranges.words.insert(ranges.words.end(), key.begin(), key.end());
		m_rangeIdentity.emplace(value.get(), entry->second);
		return entry->second;
	}

	auto chain(const Blua32InlineCallSites& value) -> u32 {
		const auto known = m_chainIdentity.find(value.get());
		if (known != m_chainIdentity.end()) return known->second;
		std::vector<u32> key;
		key.reserve(value->size() * 2);
		for (const auto& site : *value) {
			key.push_back(text(site.calleeFunctionId));
			key.push_back(range(site.callRange));
		}
		const auto [entry, inserted] = m_chainIds.try_emplace(std::move(key), static_cast<u32>(m_chainIds.size()));
		if (inserted) {
			chains.words.push_back(static_cast<u32>(value->size()));
			chains.words.insert(chains.words.end(), entry->first.begin(), entry->first.end());
		}
		m_chainIdentity.emplace(value.get(), entry->second);
		return entry->second;
	}

	auto wordRanges(const Blua32WordRanges& value) -> u32 {
		const auto known = m_intervalIdentity.find(value.get());
		if (known != m_intervalIdentity.end()) return known->second;
		std::vector<u32> key;
		key.reserve(value->size() * 2);
		for (const auto& interval : *value) {
			key.push_back(static_cast<u32>(interval.start));
			key.push_back(static_cast<u32>(interval.end));
		}
		const auto [entry, inserted] = m_intervalIds.try_emplace(std::move(key), static_cast<u32>(m_intervalIds.size()));
		if (inserted) {
			intervals.words.push_back(static_cast<u32>(value->size()));
			intervals.words.insert(intervals.words.end(), entry->first.begin(), entry->first.end());
		}
		m_intervalIdentity.emplace(value.get(), entry->second);
		return entry->second;
	}

	auto registerList(const Blua32RegisterList& value) -> u32 {
		const auto known = m_registerIdentity.find(value.get());
		if (known != m_registerIdentity.end()) return known->second;
		const auto [entry, inserted] = m_registerIds.try_emplace(*value, static_cast<u32>(m_registerIds.size()));
		if (inserted) registers.numbers(*value);
		m_registerIdentity.emplace(value.get(), entry->second);
		return entry->second;
	}

	template<class Sink>
	void write(Sink& sink, const SymbolWords& records) const {
		sink.u32(SYMBOL_MAGIC);
		sink.u32(SYMBOL_FORMAT);
		sink.varu32(static_cast<u32>(strings.size()));
		for (const auto& text : strings) sink.string(text);
		ranges.write(sink);
		chains.write(sink);
		intervals.write(sink);
		registers.write(sink);
		values.write(sink);
		records.write(sink);
	}
};

} // namespace

auto encodeBlua32SymbolsImage(const Blua32SymbolsImage& symbols) -> std::vector<u8> {
	SymbolTables tables;
	SymbolWords record;
	auto& words = record.words;
	const auto& metadata = symbols.metadata;
	const auto text = [&](const std::string& value) { words.push_back(tables.text(value)); };
	words.insert(words.end(), {symbols.imageAddress, symbols.staticLayoutToken.lo, symbols.staticLayoutToken.hi});
	record.numbers(symbols.functionAddresses);
	record.vector(symbols.moduleFunctions, [&](const auto& fn) { words.insert(words.end(), {tables.text(fn.path), fn.address}); });
	record.vector(symbols.initParticipants, [&](const auto& fn) {
		words.insert(words.end(), {tables.text(fn.functionId), tables.text(fn.slotName), static_cast<u32>(fn.system)});
	});
	words.push_back(metadata.optLevel);
	if (const auto* selection = std::get_if<std::string>(&metadata.traceStatements)) {
		words.push_back(*selection == "erase" ? 0 : 1);
	} else {
		words.push_back(2);
		record.vector(std::get<std::vector<std::string>>(metadata.traceStatements), text);
	}
	record.vector(metadata.preloadModules, text);
	record.vector(metadata.compiledModulePaths, text);
	const auto& recipe = symbols.systemRecipe;
	words.push_back(recipe.has_value());
	if (recipe) {
		const auto optionalText = [&](const std::optional<std::string>& path) {
			words.push_back(path ? tables.text(*path) + 1 : 0);
		};
		const auto optionalRole = [&](const Blua32SystemSourceRole* role) {
			words.push_back(role ? tables.text(role->path) + 1 : 0);
			if (role) text(role->exportPathKey);
		};
		optionalText(recipe->resetModule);
		optionalText(recipe->irqModule);
		optionalText(recipe->exceptionModule);
		optionalRole(recipe->preparedEntry ? &*recipe->preparedEntry : nullptr);
		optionalRole(recipe->userIrqEntry ? &*recipe->userIrqEntry : nullptr);
		optionalRole(recipe->exceptionBridge ? &*recipe->exceptionBridge : nullptr);
		record.vector(recipe->managedEntries, [&](const auto& entry) {
			text(entry.symbol);
			text(entry.path);
			words.push_back(entry.hardware ? 2 : entry.callable);
			optionalText(entry.activationRecord);
		});
		record.vector(recipe->biosExports, [&](const auto& role) { text(role.path); text(role.exportPathKey);
			words.push_back(role.softwareResults ? *role.softwareResults + 1 : 0);
			optionalText(role.softwareLinkSymbol);
		});
	}
	record.vector(metadata.functionIds, text);
	record.vector(metadata.functionDisplayNames, text);
	record.vector(metadata.functionDefinitions, [&](const auto& range) { words.push_back(tables.range(range)); });
	record.vector(metadata.globalNames, text);
	record.vector(metadata.systemGlobalNames, text);
	std::vector<std::string> slots;
	slots.reserve(metadata.staticFunctionIdBySlot.size());
	for (const auto& [slot, id] : metadata.staticFunctionIdBySlot) slots.push_back(slot);
	std::sort(slots.begin(), slots.end());
	record.vector(slots, [&](const auto& slot) {
		words.insert(words.end(), {tables.text(slot), tables.text(metadata.staticFunctionIdBySlot.at(slot))});
	});
	record.vector(metadata.debugInlineCallSiteChains, [&](const auto& chain) { words.push_back(tables.chain(chain)); });
	words.push_back(static_cast<u32>(metadata.debugRanges.size()));
	for (size_t start = 0; start < metadata.debugRanges.size();) {
		const u32 range = tables.range(metadata.debugRanges[start]);
		const u32 chain = metadata.debugInlineCallSiteChainIds[start];
		size_t end = start + 1;
		while (end < metadata.debugRanges.size() && metadata.debugInlineCallSiteChainIds[end] == chain
			&& tables.range(metadata.debugRanges[end]) == range) ++end;
		words.insert(words.end(), {static_cast<u32>(end - start), range, chain});
		start = end;
	}
	record.vector(metadata.statementPointsByFunction, [&](const auto& points) { record.vector(points, [&](const auto& point) {
		words.insert(words.end(), {static_cast<u32>(point.wordOffset), tables.range(point.range), tables.chain(point.inlineCallSites)});
	}); });
	record.vector(metadata.resumePointsByFunction, [&](const auto& points) { record.vector(points, [&](const auto& point) {
		words.insert(words.end(), {static_cast<u32>(point.wordOffset), tables.range(point.range), static_cast<u32>(point.op),
			tables.chain(point.inlineCallSites), point.resumeId ? tables.text(*point.resumeId) + 1 : 0});
		words.insert(words.end(), {tables.registerList(point.liveRegisters), tables.registerList(point.uses), tables.registerList(point.defs)});
	}); });
	record.vector(metadata.localSlotsByFunction, [&](const auto& slots) { record.vector(slots, [&](const auto& slot) {
		words.insert(words.end(), {static_cast<u32>(slot.argumentIndex), tables.text(slot.name), static_cast<u32>(slot.isConst),
			static_cast<u32>(slot.registerIndex), tables.range(slot.definition), tables.range(slot.scope),
			tables.chain(slot.inlineCallSites), tables.wordRanges(slot.liveWordRanges), tables.valueLocations(slot.valueLocations),
			slot.scalarType ? static_cast<u32>(*slot.scalarType) : 0u});
	}); });
	record.vector(metadata.outerBindingsByFunction, [&](const auto& slots) { record.vector(slots, [&](const auto& slot) {
		words.push_back(slot.declarationIndex);
		if (slot.location) words.insert(words.end(), {slot.location->inStack ? 1u : 2u, static_cast<u32>(slot.location->index)});
		else words.push_back(0);
		words.insert(words.end(), {tables.chain(slot.inlineCallSites), tables.wordRanges(slot.liveWordRanges), tables.valueLocations(slot.valueLocations)});
	}); });
	record.vector(metadata.lexicalDeclarations, [&](const auto& local) {
		words.insert(words.end(), {tables.text(local.functionId), tables.text(local.name), static_cast<u32>(local.kind),
			static_cast<u32>(local.isConst), tables.range(local.definition), local.scalarType ? static_cast<u32>(*local.scalarType) : 0u});
	});
	record.vector(metadata.upvalueBindingsByFunction, [&](const auto& bindings) { record.numbers(bindings); });
	record.vector(metadata.staticScopes.declarations, [&](const auto& declaration) {
		words.insert(words.end(), {tables.text(declaration.name), tables.range(declaration.definition), static_cast<u32>(declaration.kind)});
		if (declaration.kind != StaticDeclarationKind::Type) words.push_back(*declaration.address);
	});
	record.numbers(metadata.staticScopes.globals);
	record.vector(metadata.staticScopes.bindingsByFunction, [&](const auto& bindings) { record.vector(bindings, [&](const auto& binding) {
		words.insert(words.end(), {binding.declarationIndex, binding.inlineDepth, tables.wordRanges(binding.visibleWordRanges)});
	}); });
	const size_t frameCountWord = words.size();
	words.push_back(0u);
	for (u32 slot = 0; slot < metadata.softwareFramesByFunction.size(); ++slot) {
		const auto& frame = metadata.softwareFramesByFunction[slot];
		if (!frame) continue;
		++words[frameCountWord];
		words.insert(words.end(), {slot, frame->entry});
		record.vector(frame->calls, [&](const auto& call) {
			words.insert(words.end(), {call.startWordOffset, call.wordOffset, call.continuationWordOffset, call.endWordOffset, call.baseDelta});
			record.numbers(call.targetFunctions);
			record.numbers(call.liveAfter);
			words.push_back(tables.wordRanges(call.targetLiveWordRanges));
			const auto& bios = call.biosTarget;
			words.push_back(bios ? tables.text(bios->path) + 1 : 0);
			if (bios) {
				text(bios->exportPathKey);
				words.push_back(bios->width);
			}
		});
		record.vector(frame->linkSlots, [&](const auto& link) { words.insert(words.end(), {link.wordOffset, link.slot}); });
		record.vector(frame->tailJumps, [&](const auto& jump) { words.insert(words.end(), {jump.wordOffset, jump.targetFunction}); });
	}
	BinarySize size;
	tables.write(size, record);
	std::vector<u8> bytes(size.length);
	BinaryWriter writer(bytes);
	tables.write(writer, record);
	return bytes;
}

auto decodeBlua32SymbolsImage(std::span<const u8> bytes) -> Blua32SymbolsImage {
	BinaryReader reader(bytes);
	if (reader.u32() != SYMBOL_MAGIC || reader.u32() != SYMBOL_FORMAT)
		throw std::runtime_error("Unsupported BLua32 symbols format. Rebuild the ROM.");
	std::vector<std::string> strings;
	const u32 stringCount = reader.varu32();
	strings.reserve(stringCount);
	for (u32 index = 0; index < stringCount; ++index) strings.push_back(reader.string());
	SymbolWordReader rangeReader(reader);
	std::vector<Blua32SourceRange> ranges{nullptr};
	ranges.reserve(1 + rangeReader.length() / 5);
	while (rangeReader.position() < rangeReader.length()) {
		ranges.push_back(std::make_shared<const SourceRange>(SourceRange{strings[rangeReader.word()],
			{static_cast<i32>(rangeReader.word()), static_cast<i32>(rangeReader.word())},
			{static_cast<i32>(rangeReader.word()), static_cast<i32>(rangeReader.word())}}));
	}
	SymbolWordReader chainReader(reader);
	std::vector<Blua32InlineCallSites> chains;
	while (chainReader.position() < chainReader.length()) {
		chains.push_back(std::make_shared<const std::vector<Blua32InlineCallSite>>(chainReader.vector([&] {
			return Blua32InlineCallSite{strings[chainReader.word()], ranges[chainReader.word()]};
		})));
	}
	SymbolWordReader intervalReader(reader);
	std::vector<Blua32WordRanges> intervals;
	while (intervalReader.position() < intervalReader.length()) {
		intervals.push_back(std::make_shared<const std::vector<ProgramWordRange>>(intervalReader.vector([&] {
			return ProgramWordRange{static_cast<i32>(intervalReader.word()), static_cast<i32>(intervalReader.word())};
		})));
	}
	SymbolWordReader registerReader(reader);
	std::vector<Blua32RegisterList> registers;
	while (registerReader.position() < registerReader.length()) {
		registers.push_back(std::make_shared<const std::vector<i32>>(registerReader.numbers<i32>()));
	}
	SymbolWordReader valueReader(reader);
	std::vector<Blua32DebugValueRanges> values;
	while (valueReader.position() < valueReader.length()) {
		u32 previousEnd = 0;
		values.push_back(std::make_shared<const std::vector<Blua32DebugValueRange>>(valueReader.vector([&] {
			Blua32DebugValueRange range{valueReader.word(), valueReader.word(), {static_cast<Blua32DebugValueKind>(valueReader.word())}};
			if (range.start < previousEnd || range.end <= range.start) throw BMSX_RUNTIME_ERROR("Invalid BLua32 debug value PC range.");
			previousEnd = range.end;
			auto& location = range.location;
			switch (location.kind) {
			case Blua32DebugValueKind::Constant: location.tag = valueReader.word(); location.word = valueReader.word(); break;
			case Blua32DebugValueKind::Scalar: {
				location.registerIndex = valueReader.word(); location.tag = valueReader.word(); const u32 zero = valueReader.word();
				if (zero > 1) throw BMSX_RUNTIME_ERROR("Invalid BLua32 nullable debug value."); location.zeroIsNil = zero != 0; break;
			}
			case Blua32DebugValueKind::Boolean: case Blua32DebugValueKind::Unsigned: location.registerIndex = valueReader.word(); break;
			case Blua32DebugValueKind::UnsignedConstant: location.word = valueReader.word(); break;
			case Blua32DebugValueKind::Pair: location.registerIndex = valueReader.word(); location.tagRegisterIndex = valueReader.word(); break;
			default: throw BMSX_RUNTIME_ERROR("Unknown BLua32 debug value location.");
			}
			return range;
		})));
	}
	SymbolWordReader record(reader);
	const auto text = [&]() -> const std::string& { return strings[record.word()]; };
	Blua32SymbolsImage symbols;
	symbols.imageAddress = record.word();
	symbols.staticLayoutToken = {record.word(), record.word()};
	symbols.functionAddresses = record.numbers();
	symbols.moduleFunctions = record.vector([&] { return Blua32ModuleFunction{text(), record.word()}; });
	symbols.initParticipants = record.vector([&] { return Blua32InitParticipant{text(), text(), record.word() != 0}; });
	auto& metadata = symbols.metadata;
	metadata.optLevel = record.word();
	const u32 traceKind = record.word();
	switch (traceKind) {
		case 0: metadata.traceStatements = std::string("erase"); break;
		case 1: metadata.traceStatements = std::string("emit"); break;
		case 2: metadata.traceStatements = record.vector([&] { return std::string(text()); }); break;
	}
	metadata.preloadModules = record.vector([&] { return std::string(text()); });
	metadata.compiledModulePaths = record.vector([&] { return std::string(text()); });
	if (record.word() != 0) {
		const auto optionalText = [&]() -> std::optional<std::string> {
			const auto index = record.word();
			return index == 0 ? std::nullopt : std::optional{strings[index - 1]};
		};
		const auto optionalRole = [&]() -> std::optional<Blua32SystemSourceRole> {
			auto path = optionalText();
			if (!path) return std::nullopt;
			return Blua32SystemSourceRole{std::move(*path), text()};
		};
		auto& recipe = symbols.systemRecipe.emplace();
		recipe.resetModule = optionalText();
		recipe.irqModule = optionalText();
		recipe.exceptionModule = optionalText();
		recipe.preparedEntry = optionalRole();
		recipe.userIrqEntry = optionalRole();
		recipe.exceptionBridge = optionalRole();
		recipe.managedEntries = record.vector([&] { Blua32ManagedSourceEntry entry;
			entry.symbol = text(); entry.path = text();
			const auto kind = record.word();
			entry.callable = kind == 1; entry.hardware = kind == 2;
			entry.activationRecord = optionalText();
			return entry; });
		recipe.biosExports = record.vector([&] { Blua32SoftwareExport entry;
			entry.path = text(); entry.exportPathKey = text();
			const auto count = record.word();
			if (count) entry.softwareResults = count - 1;
			entry.softwareLinkSymbol = optionalText();
			return entry; });
	}
	metadata.functionIds = record.vector([&] { return std::string(text()); });
	metadata.functionDisplayNames = record.vector([&] { return std::string(text()); });
	metadata.functionDefinitions = record.vector([&] { return ranges[record.word()]; });
	metadata.globalNames = record.vector([&] { return std::string(text()); });
	metadata.systemGlobalNames = record.vector([&] { return std::string(text()); });
	const u32 staticFunctionCount = record.word();
	for (u32 index = 0; index < staticFunctionCount; ++index) {
		const std::string& slot = text();
		metadata.staticFunctionIdBySlot.emplace(slot, text());
	}
	metadata.debugInlineCallSiteChains = record.vector([&] { return chains[record.word()]; });
	const u32 wordCount = record.word();
	metadata.debugRanges.resize(wordCount);
	metadata.debugInlineCallSiteChainIds.resize(wordCount);
	for (u32 start = 0; start < wordCount;) {
		const u32 count = record.word(), range = record.word(), chain = record.word();
		if (count == 0 || count > wordCount - start) throw std::runtime_error("Invalid BLua32 symbol PC run.");
		std::fill_n(metadata.debugRanges.begin() + start, count, ranges[range]);
		std::fill_n(metadata.debugInlineCallSiteChainIds.begin() + start, count, chain);
		start += count;
	}
	metadata.statementPointsByFunction = record.vector([&] { return record.vector([&] {
		return Blua32StatementPoint{static_cast<i32>(record.word()), ranges[record.word()], chains[record.word()]};
	}); });
	metadata.resumePointsByFunction = record.vector([&] { return record.vector([&] {
		Blua32ResumePoint point;
		point.wordOffset = static_cast<i32>(record.word());
		point.range = ranges[record.word()];
		point.op = static_cast<OpCode>(record.word());
		point.inlineCallSites = chains[record.word()];
		const u32 resumeId = record.word();
		if (resumeId != 0) point.resumeId = strings[resumeId - 1];
		point.liveRegisters = registers[record.word()];
		point.uses = registers[record.word()];
		point.defs = registers[record.word()];
		return point;
	}); });
	metadata.localSlotsByFunction = record.vector([&] { return record.vector([&] {
		return Blua32LocalSlotDebug{static_cast<i32>(record.word()), text(), record.word() != 0, static_cast<i32>(record.word()),
			ranges[record.word()], ranges[record.word()], chains[record.word()], intervals[record.word()], values.at(record.word()), readScalarType(record.word())};
	}); });
	metadata.outerBindingsByFunction = record.vector([&] { return record.vector([&] {
		Blua32OuterBindingDebug slot;
		slot.declarationIndex = record.word();
		const u32 locationKind = record.word();
		if (locationKind != 0) slot.location = Blua32UpvalueRecord{locationKind == 1, record.word()};
		slot.inlineCallSites = chains[record.word()];
		slot.liveWordRanges = intervals[record.word()];
		slot.valueLocations = values.at(record.word());
		return slot;
	}); });
	metadata.lexicalDeclarations = record.vector([&] {
		return Blua32LexicalDeclarationDebug{text(), text(), static_cast<LexicalDeclarationKind>(record.word()),
			record.word() != 0, ranges[record.word()], readScalarType(record.word())};
	});
	metadata.upvalueBindingsByFunction = record.vector([&] { return record.numbers(); });
	metadata.staticScopes.declarations = record.vector([&] {
		Blua32StaticDeclarationDebug declaration{text(), ranges[record.word()], static_cast<StaticDeclarationKind>(record.word()), std::nullopt};
		if (declaration.kind != StaticDeclarationKind::Type) declaration.address = record.word();
		return declaration;
	});
	metadata.staticScopes.globals = record.numbers();
	metadata.staticScopes.bindingsByFunction = record.vector([&] { return record.vector([&] {
		return Blua32StaticBindingDebug{record.word(), record.word(), intervals[record.word()]};
	}); });
	metadata.softwareFramesByFunction.resize(metadata.functionIds.size());
	for (u32 count = record.word(); count != 0u; --count) {
		const u32 slot = record.word();
		metadata.softwareFramesByFunction[slot] = Blua32SoftwareFrameDebug{
			record.word() != 0u,
			record.vector([&] {
				Blua32SoftwareCallDebug call{record.word(), record.word(), record.word(), record.word(), record.word(),
					record.numbers(), record.numbers(), intervals[record.word()], std::nullopt};
				const u32 path = record.word();
				if (path != 0) call.biosTarget = Blua32SoftwareBiosTarget{strings[path - 1], text(), record.word()};
				return call;
			}),
			record.vector([&] { return Blua32SoftwareLinkSlotDebug{record.word(), record.word()}; }),
			record.vector([&] { return Blua32SoftwareTailJumpDebug{record.word(), record.word()}; }),
		};
	}
	if (record.position() != record.length()) throw std::runtime_error("Trailing BLua32 symbol words.");
	reader.finish();
	return symbols;
}

} // namespace bmsx
