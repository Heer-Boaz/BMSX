#include "blua32_type_metadata.h"
#include "blua32_image.h"
#include "common/endian.h"
#include "common/utf8.h"
#include "spec/bmsx/memory_map.h"

#include <algorithm>
#include <unordered_set>

namespace bmsx {
namespace {
u64 align(u64 value, u32 alignment) { return (value + alignment - 1) & ~static_cast<u64>(alignment - 1); }
bool utf8Less(const std::string& a, const std::string& b) {
	return std::lexicographical_compare(a.begin(), a.end(), b.begin(), b.end(), [](char x, char y) { return static_cast<u8>(x) < static_cast<u8>(y); });
}
void checkName(const std::string& name, bool empty = false) {
	if (!empty && name.empty()) throw BMSX_RUNTIME_ERROR("BLua32 contract name is empty.");
	scalarUtf8Text({reinterpret_cast<const u8*>(name.data()), name.size()});
}
class ContractReader {
	std::span<const u8> bytes;
	size_t offset = 0;
public:
	explicit ContractReader(std::span<const u8> value) : bytes(value) {}
	u32 word() {
		if (bytes.size() - offset < 4) throw BMSX_RUNTIME_ERROR("Truncated BLua32 contract.");
		const u32 value = readLE32(bytes.data() + offset); offset += 4; return value;
	}
	std::span<const u8> payload(u32 count) {
		const u64 extent = align(count, 4);
		if (extent > bytes.size() - offset) throw BMSX_RUNTIME_ERROR("Truncated BLua32 contract payload.");
		const auto result = bytes.subspan(offset, count);
		for (size_t i = count; i < extent; ++i) if (bytes[offset + i] != 0) throw BMSX_RUNTIME_ERROR("BLua32 contract padding is not zero.");
		offset += static_cast<size_t>(extent); return result;
	}
	std::string name(u32 count, bool empty = false) {
		std::string result(scalarUtf8Text(payload(count))); checkName(result, empty); return result;
	}
	void count(u32 count, u32 minimumBytes) const {
		if (count > (bytes.size() - offset) / minimumBytes) throw BMSX_RUNTIME_ERROR("BLua32 contract count exceeds its payload.");
	}
	void finish() const { if (offset != bytes.size()) throw BMSX_RUNTIME_ERROR("Trailing BLua32 contract bytes."); }
};
class ContractWriter {
public:
	std::vector<u8> bytes;
	void word(u32 value) { const size_t offset = bytes.size(); bytes.resize(offset + 4); writeLE32(bytes.data() + offset, value); }
	void name(const std::string& value) {
		checkName(value, true); const size_t offset = bytes.size(); bytes.resize(offset + static_cast<size_t>(align(value.size(), 4)));
		std::copy(value.begin(), value.end(), bytes.begin() + offset);
	}
};
std::vector<Blua32ContractEntry> decodeManifest(std::span<const u8> bytes) {
	ContractReader reader(bytes); const u32 count = reader.word(); reader.count(count, 16);
	std::vector<Blua32ContractEntry> result;
	for (u32 index = 0; index < count; ++index) {
		const u32 kind = reader.word(), nameCount = reader.word(), contractCount = reader.word(), owner = reader.word();
		if ((kind != 3 && kind != 4) || owner > 1) throw BMSX_RUNTIME_ERROR("Unsupported R1 manifest entry or owner.");
		std::string name = reader.name(nameCount);
		if (!result.empty() && !utf8Less(result.back().name, name)) throw BMSX_RUNTIME_ERROR("BLua32 contract names are not strictly UTF-8 sorted.");
		const auto contract = reader.payload(contractCount);
		decodeBlua32TypeContract(name, contract, kind == 3);
		result.push_back({kind, owner, std::move(name), {contract.begin(), contract.end()}});
	}
	reader.finish(); return result;
}
std::unordered_set<std::string> typeClosure(std::span<const Blua32RecordTypeImport> types, std::vector<std::string> pending) {
	std::unordered_map<std::string, const Blua32RecordType*> named;
	for (const auto& entry : types) named.emplace(entry.type.name, &entry.type);
	std::unordered_set<std::string> seen;
	while (!pending.empty()) {
		std::string name = std::move(pending.back()); pending.pop_back();
		if (!seen.insert(name).second) continue;
		const auto entry = named.find(name);
		if (entry == named.end()) throw BMSX_RUNTIME_ERROR("Incomplete BLua32 nominal type closure.");
		for (const auto& field : entry->second->fields) if (!field.type.name.empty()) pending.push_back(field.type.name);
		if (entry->second->elementType && !entry->second->elementType->name.empty()) pending.push_back(entry->second->elementType->name);
	}
	return seen;
}
} // namespace

std::vector<u8> encodeBlua32TypeContract(const Blua32RecordType& type) {
	ContractWriter writer;
	writer.word(type.descriptorKind); writer.word(type.bodyBytes); writer.word(type.alignment); writer.word(type.stride);
	writer.word(static_cast<u32>(type.fields.size())); writer.word(static_cast<u32>(type.edges.size()));
	if (type.descriptorKind == 2) {
		const auto& element = type.elementType.value();
		writer.word(element.kind); writer.word(static_cast<u32>(element.name.size())); writer.name(element.name);
	}
	for (const auto& field : type.fields) {
		checkName(field.name); writer.word(static_cast<u32>(field.name.size())); writer.word(field.offset); writer.word(0); writer.name(field.name);
		writer.word(field.type.kind); writer.word(static_cast<u32>(field.type.name.size())); writer.name(field.type.name);
	}
	for (const auto& edge : type.edges) { writer.word(edge.offset); writer.word(edge.kind); }
	return std::move(writer.bytes);
}

Blua32RecordType decodeBlua32TypeContract(std::string name, std::span<const u8> bytes, bool exported) {
	ContractReader reader(bytes);
	Blua32RecordType type{std::move(name), reader.word(), reader.word(), reader.word(), reader.word(), {}, {}, exported, {}};
	if (type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 5) throw BMSX_RUNTIME_ERROR("Unsupported managed descriptor kind.");
	const u32 fields = reader.word(), edges = reader.word();
	if (type.descriptorKind == 2) { const u32 kind = reader.word(); type.elementType = Blua32TypeReference{kind, reader.name(reader.word(), true)}; }
	reader.count(fields, 20);
	for (u32 index = 0; index < fields; ++index) {
		const u32 count = reader.word(), offset = reader.word(), flags = reader.word();
		if (flags != 0) throw BMSX_RUNTIME_ERROR("BLua32 field flags are reserved.");
		std::string field = reader.name(count); const u32 kind = reader.word(); std::string nominal = reader.name(reader.word(), true);
		type.fields.push_back({std::move(field), offset, {kind, std::move(nominal)}});
	}
	reader.count(edges, 8);
	for (u32 index = 0; index < edges; ++index) {
		const u32 offset = reader.word(), kind = reader.word();
		if (kind > 255) throw BMSX_RUNTIME_ERROR("BLua32 edge reserved bytes are not zero.");
		type.edges.push_back({offset, kind});
	}
	reader.finish(); return type;
}

void validateBlua32TypeLayouts(std::span<const Blua32RecordType* const> types) {
	std::unordered_map<std::string, const Blua32RecordType*> named;
	for (const auto* type : types) {
		checkName(type->name);
		if (!named.emplace(type->name, type).second) throw BMSX_RUNTIME_ERROR("Duplicate nominal BLua32 type.");
	}
	const auto typeName = [](const Blua32TypeReference& type) {
		std::string name = type.name;
		if (name.empty()) switch (type.kind & ~BLUA32_TYPE_NULLABLE) {
		case 1: name = "bool"; break;
		case 2: name = "i32"; break;
		case 3: name = "u32"; break;
		case 4: name = "f32"; break;
		case 7: name = "string"; break;
		case 8: name = "table"; break;
		case 9: name = "thread"; break;
		case 15: name = "value"; break;
		default: throw BMSX_RUNTIME_ERROR("Unsupported managed type name.");
		}
		if ((type.kind & BLUA32_TYPE_NULLABLE) != 0) name += '?';
		return name;
	};
	std::unordered_map<std::string, u32> state;
	std::function<void(const Blua32RecordType&)> validate = [&](const Blua32RecordType& type) {
		const u32 status = state[type.name]; if (status == 2) return;
		if (status == 1) throw BMSX_RUNTIME_ERROR("Recursive inline BLua32 layout.");
		state[type.name] = 1;
		if ((type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 5) || type.bodyBytes > MAIN_RAM_SIZE)
			throw BMSX_RUNTIME_ERROR("Invalid managed type body or kind.");
		u64 cursor = 0; u32 alignment = 1;
		std::unordered_set<std::string> fieldNames;
		std::vector<Blua32TypeEdge> expected;
		struct Storage { u32 width, alignment, edge; const Blua32RecordType* nested; };
		const auto storage = [&](const Blua32TypeReference& ref) {
			const u32 kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
			if ((ref.kind & BLUA32_TYPE_NULLABLE) != 0 && kind != 7 && kind != 8 && kind != 9 && kind != 11 && kind != 12)
				throw BMSX_RUNTIME_ERROR("Unsupported managed nullable type.");
			Storage result{4, 4, 0, nullptr};
			switch (kind) {
			case 1: case 2: case 3: case 4: break;
			case 7: result.edge = 5; break;
			case 8: result.edge = 6; break;
			case 9: result.edge = 9; break;
			case 11: case 12: case 13: {
				const auto target = named.find(ref.name);
				const u32 descriptorKind = kind == 11 ? 1u : kind == 12 ? 2u : 5u;
				if (target == named.end() || target->second->descriptorKind != descriptorKind)
					throw BMSX_RUNTIME_ERROR("Unknown nominal BLua32 storage type.");
				if (kind == 11 || kind == 12) result.edge = kind == 11 ? 13 : 14;
				else { result.nested = target->second; validate(*result.nested); result.width = result.nested->bodyBytes; result.alignment = result.nested->alignment; }
				break;
			}
			case 15: result.width = result.alignment = 8; result.edge = 255; break;
			default: throw BMSX_RUNTIME_ERROR("Unsupported managed storage type.");
			}
			if (kind != 11 && kind != 12 && kind != 13 && !ref.name.empty()) throw BMSX_RUNTIME_ERROR("Primitive BLua32 TypeRef has a nominal name.");
			return result;
		};
		const auto appendEdges = [&](const Storage& layout, u32 offset) {
			if (layout.nested) for (const auto& child : layout.nested->edges) expected.push_back({offset + child.offset, child.kind});
			else if (layout.edge != 0) expected.push_back({offset, layout.edge});
		};
		if (type.descriptorKind == 2) {
			if (!type.elementType || !type.fields.empty() || type.bodyBytes != 16) throw BMSX_RUNTIME_ERROR("Invalid BLua32 array descriptor.");
			const auto element = storage(*type.elementType);
			if (type.name != "array<" + typeName(*type.elementType) + ">" || type.stride != align(element.width, element.alignment)
				|| type.alignment != element.alignment) throw BMSX_RUNTIME_ERROR("BLua32 array name, stride or alignment disagrees with its element.");
			appendEdges(element, 0);
		} else {
			if (type.elementType || type.stride != 0) throw BMSX_RUNTIME_ERROR("Non-array BLua32 descriptor has element metadata.");
			for (const auto& field : type.fields) {
				checkName(field.name);
				if (!fieldNames.insert(field.name).second) throw BMSX_RUNTIME_ERROR("Duplicate BLua32 field name.");
				const auto layout = storage(field.type);
				cursor = align(cursor, layout.alignment);
				if (field.offset != cursor) throw BMSX_RUNTIME_ERROR("BLua32 field offset disagrees with declared layout.");
				alignment = std::max(alignment, layout.alignment); appendEdges(layout, static_cast<u32>(cursor)); cursor += layout.width;
			}
			const u64 bodyBytes = type.descriptorKind == 1 ? align(16 + cursor, 8) : align(cursor, alignment);
			if (type.bodyBytes != bodyBytes || type.alignment != alignment) throw BMSX_RUNTIME_ERROR("BLua32 descriptor disagrees with its fields.");
		}
		if (type.edges != expected) throw BMSX_RUNTIME_ERROR("BLua32 trace edges disagree with its storage.");
		state[type.name] = 2;
	};
	for (const auto* type : types) validate(*type);
}

Blua32TypeMetadata readBlua32TypeMetadata(std::span<const u8> bytes, u32 imageAddress, const Blua32TypeImageHeader& header) {
	Blua32TypeMetadata metadata;
	const bool system = imageAddress < CART_ROM_BASE;
	const u32 qualifier = system ? 0u : header.contractManifestAddress & 0xc0000000u;
	if (!system && (qualifier & CART_READ_QUALIFIER) == 0) throw BMSX_RUNTIME_ERROR("Cartridge type metadata is not bus-qualified.");
	const auto word = [&](size_t offset) { return readLE32(bytes.data() + offset); };
	const auto at = [&](u32 address, u64 count, u32 alignment = 4, bool retain = true) -> size_t {
		const u32 raw = address & 0x3fffffffu;
		if ((address & 0xc0000000u) != qualifier || address == 0 || (raw & (alignment - 1)) != 0 || raw < imageAddress
			|| raw - imageAddress > bytes.size() || count > bytes.size() - (raw - imageAddress))
			throw BMSX_RUNTIME_ERROR("BLua32 type metadata is outside its owning image.");
		if (retain) metadata.typeMetadataRanges.push_back({address, static_cast<u32>(count)});
		return raw - imageAddress;
	};
	const auto table = [&](u32 address, u32 count, u32 stride) -> size_t {
		if (count == 0) { if (address != 0) throw BMSX_RUNTIME_ERROR("Empty BLua32 type table has an address."); return 0; }
		return at(address, static_cast<u64>(count) * stride);
	};
	const auto string = [&](u32 address) {
		const size_t offset = at(address, BLUA32_STRING_RECORD_HEADER_SIZE, 8, false);
		if (word(offset) != (BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG)) throw BMSX_RUNTIME_ERROR("BLua32 type name is not an immutable String record.");
		const u32 count = word(offset + BLUA32_STRING_LENGTH_OFFSET);
		at(address, align(BLUA32_STRING_RECORD_HEADER_SIZE + static_cast<u64>(count), 8), 8);
		std::string name(scalarUtf8Text(bytes.subspan(offset + BLUA32_STRING_RECORD_HEADER_SIZE, count)));
		checkName(name); return name;
	};
	if (header.signatureCount != 0 || header.signatureDirectoryAddress != 0) throw BMSX_RUNTIME_ERROR("Signature directories are not active in R1.");
	if (header.contractManifestByteCount < 4) throw BMSX_RUNTIME_ERROR("BLua32 image has no complete contract manifest.");
	const size_t manifest = at(header.contractManifestAddress, header.contractManifestByteCount, 4, false);
	metadata.contractManifest = decodeManifest(bytes.subspan(manifest, header.contractManifestByteCount));
	const size_t directory = table(header.typeDirectoryAddress, header.typeCount, 4);
	std::unordered_set<std::string> names; std::unordered_set<u32> addresses;
	const auto typeRef = [&](u32 address) {
		const size_t ref = at(address, BLUA32_TYPE_REF_SIZE); const u32 kind = word(ref), detail = word(ref + 4), baseKind = kind & ~BLUA32_TYPE_NULLABLE;
		if ((baseKind != 1 && baseKind != 2 && baseKind != 3 && baseKind != 4 && baseKind != 7 && baseKind != 8 && baseKind != 9 && baseKind != 11 && baseKind != 12 && baseKind != 13 && baseKind != 15)
			|| ((kind & BLUA32_TYPE_NULLABLE) != 0 && baseKind != 7 && baseKind != 8 && baseKind != 9 && baseKind != 11 && baseKind != 12))
			throw BMSX_RUNTIME_ERROR("Unsupported managed TypeRef.");
		if (baseKind == 11 || baseKind == 12 || baseKind == 13) {
			if ((detail & 7) != 0 || detail == 0) throw BMSX_RUNTIME_ERROR("Invalid BLua32 nominal type address.");
			if (system || detail >= SYSTEM_ROM_SIZE) at(detail, BLUA32_TYPE_DESCRIPTOR_SIZE, 8, false);
		} else if (detail != 0) throw BMSX_RUNTIME_ERROR("Primitive BLua32 TypeRef has a detail address.");
		return Blua32PhysicalTypeReference{kind, detail};
	};
	for (u32 index = 0; index < header.typeCount; ++index) {
		const u32 address = word(directory + index * 4ull); const size_t offset = at(address, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		if (!addresses.insert(address).second) throw BMSX_RUNTIME_ERROR("Duplicate BLua32 descriptor address.");
		Blua32TypeDescriptor type{address, word(offset), word(offset + 4), word(offset + 8), word(offset + 12), {}, word(offset + 24), word(offset + 32), word(offset + 20), {}, {}, 0, {}};
		type.elementTypeRefAddress = word(offset + 36);
		if ((type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 5) || type.bodyBytes > MAIN_RAM_SIZE
			|| (type.descriptorKind == 1 && (type.bodyBytes < 16 || (type.bodyBytes & 7) != 0))
			|| (type.alignment != 1 && type.alignment != 2 && type.alignment != 4 && type.alignment != 8)
			|| type.stride > MAIN_RAM_SIZE
			|| (type.descriptorKind == 2 ? type.bodyBytes != 16 || type.elementTypeRefAddress == 0 : type.stride != 0 || type.elementTypeRefAddress != 0)
			|| word(offset + 40) != 0 || word(offset + 44) != 0)
			throw BMSX_RUNTIME_ERROR("Invalid managed descriptor body, alignment or reserved fields.");
		if (type.descriptorKind == 2) type.elementType = typeRef(type.elementTypeRefAddress);
		type.name = string(type.nameAddress);
		if (!names.insert(type.name).second) throw BMSX_RUNTIME_ERROR("Duplicate nominal BLua32 descriptor.");
		const u32 fieldCount = word(offset + 28), edgeCount = word(offset + 16);
		if (type.descriptorKind == 2 && fieldCount != 0) throw BMSX_RUNTIME_ERROR("BLua32 array descriptor has fields.");
		const size_t fields = table(type.fieldTableAddress, fieldCount, BLUA32_TYPE_FIELD_SIZE), edges = table(type.edgeTableAddress, edgeCount, BLUA32_TYPE_EDGE_SIZE);
		std::unordered_set<std::string> fieldNames;
		for (u32 field = 0; field < fieldCount; ++field) {
			const size_t record = fields + field * static_cast<size_t>(BLUA32_TYPE_FIELD_SIZE);
			const u32 nameAddress = word(record), refAddress = word(record + 4); std::string name = string(nameAddress);
			if (!fieldNames.insert(name).second || word(record + 12) != 0) throw BMSX_RUNTIME_ERROR("Duplicate field or nonzero BLua32 field flags.");
			const auto ref = typeRef(refAddress);
			type.fields.push_back({std::move(name), nameAddress, refAddress, word(record + 8), ref.kind, ref.detail});
		}
		for (u32 edge = 0; edge < edgeCount; ++edge) {
			const size_t record = edges + edge * static_cast<size_t>(BLUA32_TYPE_EDGE_SIZE); const u32 kind = word(record + 4);
			if (kind != 5 && kind != 6 && kind != 9 && kind != 13 && kind != 14 && kind != 255) throw BMSX_RUNTIME_ERROR("Unsupported managed trace edge or reserved bytes.");
			type.edges.push_back({word(record), kind});
		}
		metadata.types.push_back(std::move(type));
	}
	for (const auto& entry : metadata.contractManifest) {
		if (entry.kind == 3) {
			if (entry.ownerDomain != (system ? 0u : 1u) || !names.contains(entry.name)) throw BMSX_RUNTIME_ERROR("BLua32 export does not belong to this image.");
		} else if (system || entry.ownerDomain != 0 || names.contains(entry.name)) throw BMSX_RUNTIME_ERROR("Invalid R1 type import owner.");
	}
	return metadata;
}

std::vector<Blua32RecordTypeImport> bindBlua32ImageTypes(const Blua32ImageLayout& image, std::span<const Blua32RecordTypeImport> imports) {
	std::unordered_map<u32, std::string> byAddress;
	for (const auto& type : image.types) byAddress.emplace(type.address, type.name);
	std::unordered_map<std::string, const Blua32RecordTypeImport*> importedByName;
	for (const auto& entry : imports) importedByName.emplace(entry.type.name, &entry);
	std::unordered_map<std::string, const Blua32ContractEntry*> exports;
	std::vector<const Blua32RecordType*> types; std::vector<std::string> roots;
	std::unordered_set<std::string> importedNames;
	for (const auto& entry : image.contractManifest) {
		if (entry.kind == 3) { exports.emplace(entry.name, &entry); continue; }
		const auto found = importedByName.find(entry.name);
		if (found == importedByName.end() || found->second->contractBytes != entry.contractBytes)
			throw BMSX_RUNTIME_ERROR("BLua32 type import differs from the loaded System contract.");
		const auto& actual = *found->second;
		if (!byAddress.emplace(actual.address, actual.type.name).second) throw BMSX_RUNTIME_ERROR("BLua32 type owners alias one descriptor address.");
		types.push_back(&actual.type); importedNames.insert(actual.type.name);
		if (actual.type.exported) roots.push_back(actual.type.name);
	}
	if (typeClosure(imports, std::move(roots)) != importedNames) throw BMSX_RUNTIME_ERROR("BLua32 import manifest is not a complete reachable public closure.");
	const auto bindType = [&](u32 kind, u32 detail) {
		const u32 baseKind = kind & ~BLUA32_TYPE_NULLABLE; std::string name;
		if (baseKind == 11 || baseKind == 12 || baseKind == 13) {
			const auto found = byAddress.find(detail);
			if (found == byAddress.end()) throw BMSX_RUNTIME_ERROR("BLua32 TypeRef is not bound to a declared descriptor owner.");
			name = found->second;
		}
		return Blua32TypeReference{kind, std::move(name)};
	};
	std::vector<Blua32RecordTypeImport> own; own.reserve(image.types.size());
	for (const auto& descriptor : image.types) {
		Blua32RecordType type{descriptor.name, descriptor.descriptorKind, descriptor.bodyBytes, descriptor.alignment, descriptor.stride, {}, descriptor.edges, exports.contains(descriptor.name), {}};
		if (descriptor.elementType) type.elementType = bindType(descriptor.elementType->kind, descriptor.elementType->detail);
		for (const auto& field : descriptor.fields) {
			type.fields.push_back({field.name, field.offset, bindType(field.kind, field.detail)});
		}
		auto contract = encodeBlua32TypeContract(type);
		if (type.exported && exports.at(type.name)->contractBytes != contract) throw BMSX_RUNTIME_ERROR("BLua32 public contract differs from its physical descriptor.");
		own.push_back({std::move(type), descriptor.address, std::move(contract)});
		types.push_back(&own.back().type);
	}
	validateBlua32TypeLayouts(types);
	for (const auto& constant : image.constants) {
		if (const auto* descriptor = std::get_if<Blua32TypeDescriptorConstant>(&constant); descriptor && !byAddress.contains(descriptor->address))
			throw BMSX_RUNTIME_ERROR("BLua32 TypeId constant is not bound to a declared descriptor owner.");
	}
	return own;
}

void assertRetainedBlua32Types(const Blua32ImageLayout& before, const Blua32ImageLayout& after) {
	if (before.types.size() != after.types.size()) throw BMSX_RUNTIME_ERROR("Hot Resume needs a restart to change the retained type directory.");
	for (size_t i = 0; i < before.types.size(); ++i)
		if (before.types[i].address != after.types[i].address || before.types[i].name != after.types[i].name)
			throw BMSX_RUNTIME_ERROR("Hot Resume cannot relocate a live nominal TypeId.");
	for (const auto& range : before.typeMetadataRanges) {
		const u32 raw = range.address & 0x3fffffffu, first = raw - before.address;
		if (raw < after.address || raw - after.address > after.bytes.size() || range.byteCount > after.bytes.size() - (raw - after.address)
			|| !std::equal(before.bytes.begin() + first, before.bytes.begin() + first + range.byteCount, after.bytes.begin() + (raw - after.address)))
			throw BMSX_RUNTIME_ERROR("Hot Resume cannot replace metadata retained by a live TypeId; restart required.");
	}
}

} // namespace bmsx
