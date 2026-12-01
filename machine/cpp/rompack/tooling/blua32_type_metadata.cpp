#include "blua32_type_metadata.h"
#include "blua32_image.h"
#include "common/endian.h"
#include "common/utf8.h"
#include "spec/bmsx/memory_map.h"
#include "spec/blua32/metadata_address.h"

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
		if ((kind < 1 || kind > 4) || owner > 1) throw BMSX_RUNTIME_ERROR("Unsupported manifest entry or owner.");
		std::string name = reader.name(nameCount);
		if (!result.empty() && !utf8Less(result.back().name, name)) throw BMSX_RUNTIME_ERROR("BLua32 contract names are not strictly UTF-8 sorted.");
		const auto contract = reader.payload(contractCount);
		if (kind == 3 || kind == 4) decodeBlua32TypeContract(name, contract, kind == 3);
		else decodeBlua32SignatureContract(name, contract, kind == 1);
		result.push_back({kind, owner, std::move(name), {contract.begin(), contract.end()}});
	}
	reader.finish(); return result;
}
std::unordered_set<std::string> contractClosure(std::span<const Blua32RecordTypeImport> types,
 std::span<const Blua32SignatureImport> signatures, std::vector<std::string> pending) {
 std::unordered_map<std::string, const Blua32RecordType*> layouts;
 std::unordered_map<std::string, const Blua32Signature*> calls;
 for (const auto& entry : types) layouts.emplace(entry.type.name, &entry.type);
 for (const auto& entry : signatures) calls.emplace(entry.signature.name, &entry.signature);
 std::unordered_set<std::string> seen;
 while (!pending.empty()) {
  std::string name = std::move(pending.back()); pending.pop_back();
  if (!seen.insert(name).second) continue;
  const auto type = layouts.find(name); const auto signature = calls.find(name);
  if ((type == layouts.end()) == (signature == calls.end())) throw BMSX_RUNTIME_ERROR("Incomplete or ambiguous BLua32 named contract closure.");
  if (type != layouts.end()) {
   for (const auto& field : type->second->fields) if (!field.type.name.empty()) pending.push_back(field.type.name);
   if (type->second->elementType && !type->second->elementType->name.empty()) pending.push_back(type->second->elementType->name);
  } else {
   for (const auto& ref : signature->second->parameters) if (!ref.name.empty()) pending.push_back(ref.name);
   for (const auto& ref : signature->second->results) if (!ref.name.empty()) pending.push_back(ref.name);
  }
 }
 return seen;
}
} // namespace

std::vector<u8> encodeBlua32TypeContract(const Blua32RecordType& type) {
	ContractWriter writer;
	writer.word(type.descriptorKind); writer.word(type.bodyBytes); writer.word(type.alignment); writer.word(type.stride);
	writer.word(static_cast<u32>(type.fields.size())); writer.word(static_cast<u32>(type.edges.size()));
	if (type.descriptorKind == 2 || type.descriptorKind == 7) {
		const auto& element = type.elementType.value();
		writer.word(element.kind); writer.word(static_cast<u32>(element.name.size())); writer.name(element.name);
	}
	if (type.descriptorKind == 7) writer.word(type.fixedLength.value());
	for (const auto& field : type.fields) {
		checkName(field.name); writer.word(static_cast<u32>(field.name.size())); writer.word(field.offset); writer.word(0); writer.name(field.name);
		writer.word(field.type.kind); writer.word(static_cast<u32>(field.type.name.size())); writer.name(field.type.name);
	}
	for (const auto& edge : type.edges) { writer.word(edge.offset); writer.word(edge.kind); }
	return std::move(writer.bytes);
}

Blua32RecordType decodeBlua32TypeContract(std::string name, std::span<const u8> bytes, bool exported) {
	ContractReader reader(bytes);
	Blua32RecordType type{std::move(name), reader.word(), reader.word(), reader.word(), reader.word(), {}, {}, exported, {}, {}};
	if (type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 3 && type.descriptorKind != 4 && type.descriptorKind != 5 && type.descriptorKind != 7) throw BMSX_RUNTIME_ERROR("Unsupported managed descriptor kind.");
	const u32 fields = reader.word(), edges = reader.word();
	if (type.descriptorKind == 2 || type.descriptorKind == 7) { const u32 kind = reader.word(); type.elementType = Blua32TypeReference{kind, reader.name(reader.word(), true)}; }
	if (type.descriptorKind == 7) type.fixedLength = reader.word();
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

u32 expandedBlua32Effects(u32 effects) {
 if ((effects & ~BLUA32_EFFECT_MASK) != 0) throw BMSX_RUNTIME_ERROR("Invalid BLua32 effect mask.");
 if ((effects & static_cast<u32>(Blua32Effect::Alloc)) != 0) effects |= 1u | 2u | 8u | 16u | 32u;
 if ((effects & static_cast<u32>(Blua32Effect::WriteHeap)) != 0) effects |= 1u;
 return effects;
}

std::vector<u8> encodeBlua32SignatureContract(const Blua32Signature& signature) {
 if (expandedBlua32Effects(signature.effects) != signature.effects) throw BMSX_RUNTIME_ERROR("BLua32 signature effects are not expanded.");
 ContractWriter writer;
 writer.word(signature.effects); writer.word(static_cast<u32>(signature.variadic) | (static_cast<u32>(signature.openResults) << 1));
 writer.word(static_cast<u32>(signature.parameters.size())); writer.word(static_cast<u32>(signature.results.size()));
 const auto ref = [&](const Blua32TypeReference& value) { writer.word(value.kind); writer.word(static_cast<u32>(value.name.size())); writer.name(value.name); };
 for (const auto& value : signature.parameters) ref(value);
 for (const auto& value : signature.results) ref(value);
 return std::move(writer.bytes);
}

Blua32Signature decodeBlua32SignatureContract(std::string name, std::span<const u8> bytes, bool exported) {
 ContractReader reader(bytes);
 const u32 effects = reader.word(), flags = reader.word(), parameters = reader.word(), results = reader.word();
 if (expandedBlua32Effects(effects) != effects || (flags & ~3u) != 0) throw BMSX_RUNTIME_ERROR("Invalid BLua32 signature effects or flags.");
 reader.count(parameters, 8); reader.count(results, 8);
 Blua32Signature signature{std::move(name), {}, {}, effects, (flags & 1) != 0, (flags & 2) != 0, exported};
 const auto ref = [&]() { const u32 kind = reader.word(), length = reader.word(); return Blua32TypeReference{kind, reader.name(length, true)}; };
 for (u32 index = 0; index < parameters; ++index) signature.parameters.push_back(ref());
 for (u32 index = 0; index < results; ++index) signature.results.push_back(ref());
 reader.finish(); return signature;
}

void validateBlua32Signatures(std::span<const Blua32Signature* const> signatures, std::span<const Blua32RecordType* const> types) {
 std::unordered_map<std::string, const Blua32Signature*> named;
 std::unordered_map<std::string, const Blua32RecordType*> layouts;
 for (const auto* type : types) layouts.emplace(type->name, type);
 for (const auto* signature : signatures) {
  checkName(signature->name);
  if (layouts.contains(signature->name) || !named.emplace(signature->name, signature).second)
   throw BMSX_RUNTIME_ERROR("BLua32 signature names must be unique qualified contracts.");
  if (expandedBlua32Effects(signature->effects) != signature->effects) throw BMSX_RUNTIME_ERROR("BLua32 signature effects are not expanded.");
 }
 std::unordered_map<std::string, u32> state;
 std::function<void(const Blua32Signature&)> visit = [&](const Blua32Signature& signature) {
  const u32 status = state[signature.name]; if (status == 2) return;
  if (status == 1) throw BMSX_RUNTIME_ERROR("Recursive BLua32 function-type alias.");
  state[signature.name] = 1;
  const auto ref = [&](const Blua32TypeReference& value) {
   const u32 kind = value.kind & ~BLUA32_TYPE_NULLABLE;
   if ((value.kind & BLUA32_TYPE_NULLABLE) != 0 && (kind < 7 || kind > 12)) throw BMSX_RUNTIME_ERROR("Invalid nullable BLua32 signature type.");
   if (kind == 10) {
    const auto target = named.find(value.name);
    if (target == named.end()) throw BMSX_RUNTIME_ERROR("BLua32 callable signature is unresolved.");
    visit(*target->second);
   } else if (kind == 11 || kind == 12 || kind == 13) {
    const auto target = layouts.find(value.name);
    if (target == layouts.end() || (kind == 11 ? target->second->descriptorKind != 1 && target->second->descriptorKind != 4
     : target->second->descriptorKind != (kind == 12 ? 2u : 5u))) throw BMSX_RUNTIME_ERROR("BLua32 signature nominal type is unresolved.");
   } else if ((kind > 9 && kind != 15) || !value.name.empty()) throw BMSX_RUNTIME_ERROR("Invalid BLua32 signature value type.");
  };
  for (const auto& value : signature.parameters) ref(value);
  for (const auto& value : signature.results) ref(value);
  state[signature.name] = 2;
 };
 for (const auto* signature : signatures) visit(*signature);
 for (const auto* type : types) {
  const auto ref = [&](const Blua32TypeReference& value) {
   if ((value.kind & ~BLUA32_TYPE_NULLABLE) == 10 && !named.contains(value.name)) throw BMSX_RUNTIME_ERROR("BLua32 stored callable signature is unresolved.");
  };
  for (const auto& field : type->fields) ref(field.type);
  if (type->elementType) ref(*type->elementType);
 }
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
		case 0: name = "nil"; break;
		case 1: name = "bool"; break;
		case 2: name = "i32"; break;
		case 3: name = "u32"; break;
		case 4: name = "f32"; break;
		case 5: name = "word"; break;
		case 6: name = "addr"; break;
		case 7: name = "string"; break;
		case 8: name = "table"; break;
		case 9: name = "thread"; break;
		case 15: name = "value"; break;
		case 16: name = "u8"; break;
		case 17: name = "i8"; break;
		case 18: name = "u16"; break;
		case 19: name = "i16"; break;
		case 20: name = "f64"; break;
		case 21: name = "const_string_index"; break;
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
		if ((type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 3 && type.descriptorKind != 4 && type.descriptorKind != 5 && type.descriptorKind != 7) || type.bodyBytes > MAIN_RAM_SIZE)
			throw BMSX_RUNTIME_ERROR("Invalid managed type body or kind.");
		u64 cursor = type.descriptorKind == 3 ? 8u : 0u; u32 alignment = type.descriptorKind == 3 ? 4u : 1u;
		std::unordered_set<std::string> fieldNames;
		std::vector<Blua32TypeEdge> expected;
		struct Storage { u32 width, alignment, edge; const Blua32RecordType* nested; };
		const auto storage = [&](const Blua32TypeReference& ref) {
			const u32 kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
			if ((ref.kind & BLUA32_TYPE_NULLABLE) != 0 && kind != 7 && kind != 8 && kind != 9 && kind != 10 && kind != 11 && kind != 12)
				throw BMSX_RUNTIME_ERROR("Unsupported managed nullable type.");
			Storage result{4, 4, 0, nullptr};
			switch (kind) {
			case 0: result.width = 0; result.alignment = 1; break;
			case 1: case 2: case 3: case 4: case 5: case 6: case 21: break;
			case 16: case 17: result.width = result.alignment = 1; break;
			case 18: case 19: result.width = result.alignment = 2; break;
			case 20: result.width = result.alignment = 8; break;
			case 10: if (ref.name.empty()) throw BMSX_RUNTIME_ERROR("BLua32 callable has no named signature."); result.edge = 16; break;
			case 7: result.edge = 5; break;
			case 8: result.edge = 6; break;
			case 9: result.edge = 9; break;
			case 11: case 12: case 13: case 22: {
				const auto target = named.find(ref.name);
				const u32 descriptorKind = kind == 11 ? 1u : kind == 12 ? 2u : kind == 13 ? 5u : 7u;
				if (target == named.end() || (target->second->descriptorKind != descriptorKind && !(kind == 11 && target->second->descriptorKind == 4)))
					throw BMSX_RUNTIME_ERROR("Unknown nominal BLua32 storage type.");
				if (kind == 11 || kind == 12) result.edge = kind == 11 ? 13 : 14;
				else { result.nested = target->second; validate(*result.nested); result.width = result.nested->bodyBytes; result.alignment = result.nested->alignment; }
				break;
			}
			case 15: result.width = result.alignment = 8; result.edge = 255; break;
			default: throw BMSX_RUNTIME_ERROR("Unsupported managed storage type.");
			}
			if (kind != 10 && kind != 11 && kind != 12 && kind != 13 && kind != 22 && !ref.name.empty()) throw BMSX_RUNTIME_ERROR("Primitive BLua32 TypeRef has a nominal name.");
			return result;
		};
		const auto appendEdges = [&](const Storage& layout, u32 offset) {
			if (layout.nested) {
    const auto& nested = *layout.nested;
    const u32 repeat = nested.descriptorKind == 7 ? nested.fixedLength.value() : 1;
    for (u32 index = 0; index < repeat; ++index)
     for (const auto& child : nested.edges) expected.push_back({offset + index * nested.stride + child.offset, child.kind});
   }
			else if (layout.edge != 0) expected.push_back({offset, layout.edge});
		};
  if (type.descriptorKind == 2 || type.descriptorKind == 7) {
   if (!type.elementType || !type.fields.empty()) throw BMSX_RUNTIME_ERROR("Invalid BLua32 array descriptor.");
   const auto element = storage(*type.elementType);
   if (type.stride != align(element.width, element.alignment) || type.alignment != element.alignment)
    throw BMSX_RUNTIME_ERROR("BLua32 array stride or alignment disagrees with its element.");
   if (type.descriptorKind == 2) {
    if (type.name != "array<" + typeName(*type.elementType) + ">" || type.bodyBytes != 16 || type.fixedLength)
     throw BMSX_RUNTIME_ERROR("BLua32 managed array name or extent disagrees with its element.");
   } else if (!type.fixedLength || type.bodyBytes != static_cast<u64>(*type.fixedLength) * type.stride)
    throw BMSX_RUNTIME_ERROR("Invalid fixed inline array extent.");
   appendEdges(element, 0);
		} else {
			if (type.elementType || type.fixedLength || type.stride != 0) throw BMSX_RUNTIME_ERROR("Non-array BLua32 descriptor has element metadata.");
			if (type.descriptorKind == 4 && type.fields.size() != 1) throw BMSX_RUNTIME_ERROR("A typed cell has exactly one value field.");
			for (const auto& field : type.fields) {
				checkName(field.name);
				if (!fieldNames.insert(field.name).second) throw BMSX_RUNTIME_ERROR("Duplicate BLua32 field name.");
				const auto layout = storage(field.type);
				cursor = align(cursor, layout.alignment);
				if (field.offset != cursor) throw BMSX_RUNTIME_ERROR("BLua32 field offset disagrees with declared layout.");
				alignment = std::max(alignment, layout.alignment); appendEdges(layout, static_cast<u32>(cursor)); cursor += layout.width;
			}
			const u64 bodyBytes = type.descriptorKind == 5 ? align(cursor, alignment) : align(16 + cursor, 8);
			if (type.bodyBytes != bodyBytes || type.alignment != alignment) throw BMSX_RUNTIME_ERROR("BLua32 descriptor disagrees with its fields.");
		}
		if (type.edges != expected) throw BMSX_RUNTIME_ERROR("BLua32 trace edges disagree with its storage.");
		state[type.name] = 2;
	};
	for (const auto* type : types) validate(*type);
}

Blua32TypeMetadata readBlua32TypeMetadata(std::span<const u8> bytes, u32 imageAddress, const Blua32TypeImageHeader& header, ExecutionDomainId domain) {
	Blua32TypeMetadata metadata;
	const bool system = imageAddress < CART_ROM_BASE;
	if (system != (domain == SYSTEM_EXECUTION_DOMAIN_ID)) throw BMSX_RUNTIME_ERROR("BLua32 metadata owner domain disagrees with its mapped address.");
	const u32 qualifier = system ? 0u : domain == 0 ? 0x40000000u : 0xc0000000u;
	const auto bind = [&](u32 address) {
		if ((address & 0xc0000000u) != 0) throw BMSX_RUNTIME_ERROR("Immutable BLua32 metadata contains a socket-qualified address.");
		return bindBlua32MetadataAddress(address, domain);
	};
	const auto word = [&](size_t offset) { return readLE32(bytes.data() + offset); };
	const auto pointer = [&](size_t offset) { return bind(word(offset)); };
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
	if (header.contractManifestByteCount < 4) throw BMSX_RUNTIME_ERROR("BLua32 image has no complete contract manifest.");
	const size_t manifest = at(bind(header.contractManifestAddress), header.contractManifestByteCount, 4, false);
	metadata.contractManifest = decodeManifest(bytes.subspan(manifest, header.contractManifestByteCount));
	const size_t directory = table(bind(header.typeDirectoryAddress), header.typeCount, 4);
 const size_t signatureDirectory = table(bind(header.signatureDirectoryAddress), header.signatureCount, 4);
	std::unordered_set<std::string> names; std::unordered_set<u32> addresses;
	const auto typeRef = [&](u32 address) {
		const size_t ref = at(address, BLUA32_TYPE_REF_SIZE); const u32 kind = word(ref), detail = pointer(ref + 4), baseKind = kind & ~BLUA32_TYPE_NULLABLE;
  if (baseKind > 22 || baseKind == 14 || ((kind & BLUA32_TYPE_NULLABLE) != 0 && (baseKind < 7 || baseKind > 12)))
   throw BMSX_RUNTIME_ERROR("Unsupported managed TypeRef.");
  if (baseKind == 10 || baseKind == 11 || baseKind == 12 || baseKind == 13 || baseKind == 22) {
   if ((detail & 7) != 0 || detail == 0) throw BMSX_RUNTIME_ERROR("Invalid BLua32 nominal type address.");
   if (system || detail >= SYSTEM_ROM_SIZE) at(detail, baseKind == 10 ? BLUA32_SIGNATURE_SIZE : BLUA32_TYPE_DESCRIPTOR_SIZE, 8, false);
  } else if (detail != 0) throw BMSX_RUNTIME_ERROR("Primitive BLua32 TypeRef has a detail address.");
		return Blua32PhysicalTypeReference{kind, detail};
	};
	for (u32 index = 0; index < header.typeCount; ++index) {
		const u32 address = pointer(directory + index * 4ull); const size_t offset = at(address, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		if (!addresses.insert(address).second) throw BMSX_RUNTIME_ERROR("Duplicate BLua32 descriptor address.");
		Blua32TypeDescriptor type{address, word(offset), word(offset + 4), word(offset + 8), word(offset + 12), {}, pointer(offset + 24), pointer(offset + 32), pointer(offset + 20), {}, {}, 0, {}, {}};
		type.elementTypeRefAddress = pointer(offset + 36);
		if ((type.descriptorKind != 1 && type.descriptorKind != 2 && type.descriptorKind != 3 && type.descriptorKind != 4 && type.descriptorKind != 5 && type.descriptorKind != 7) || type.bodyBytes > MAIN_RAM_SIZE
			|| ((type.descriptorKind == 1 || type.descriptorKind == 3 || type.descriptorKind == 4) && (type.bodyBytes < (type.descriptorKind == 3 ? 24u : 16u) || (type.bodyBytes & 7) != 0))
			|| (type.alignment != 1 && type.alignment != 2 && type.alignment != 4 && type.alignment != 8)
			|| type.stride > MAIN_RAM_SIZE
			|| ((type.descriptorKind == 2 || type.descriptorKind == 7) ? type.elementTypeRefAddress == 0 || (type.descriptorKind == 2 && type.bodyBytes != 16) : type.stride != 0 || type.elementTypeRefAddress != 0)
			|| (type.descriptorKind != 7 && word(offset + 40) != 0) || word(offset + 44) != 0)
			throw BMSX_RUNTIME_ERROR("Invalid managed descriptor body, alignment or reserved fields.");
		if (type.descriptorKind == 2 || type.descriptorKind == 7) type.elementType = typeRef(type.elementTypeRefAddress);
  if (type.descriptorKind == 7) type.fixedLength = word(offset + 40);
		type.name = string(type.nameAddress);
		if (!names.insert(type.name).second) throw BMSX_RUNTIME_ERROR("Duplicate nominal BLua32 descriptor.");
		const u32 fieldCount = word(offset + 28), edgeCount = word(offset + 16);
		if ((type.descriptorKind == 2 || type.descriptorKind == 7) && fieldCount != 0) throw BMSX_RUNTIME_ERROR("BLua32 array descriptor has fields.");
		const size_t fields = table(type.fieldTableAddress, fieldCount, BLUA32_TYPE_FIELD_SIZE), edges = table(type.edgeTableAddress, edgeCount, BLUA32_TYPE_EDGE_SIZE);
		std::unordered_set<std::string> fieldNames;
		for (u32 field = 0; field < fieldCount; ++field) {
			const size_t record = fields + field * static_cast<size_t>(BLUA32_TYPE_FIELD_SIZE);
			const u32 nameAddress = pointer(record), refAddress = pointer(record + 4); std::string name = string(nameAddress);
			if (!fieldNames.insert(name).second || word(record + 12) != 0) throw BMSX_RUNTIME_ERROR("Duplicate field or nonzero BLua32 field flags.");
			const auto ref = typeRef(refAddress);
			type.fields.push_back({std::move(name), nameAddress, refAddress, word(record + 8), ref.kind, ref.detail});
		}
		for (u32 edge = 0; edge < edgeCount; ++edge) {
			const size_t record = edges + edge * static_cast<size_t>(BLUA32_TYPE_EDGE_SIZE); const u32 kind = word(record + 4);
			if (kind != 5 && kind != 6 && kind != 7 && kind != 9 && kind != 13 && kind != 14 && kind != 16 && kind != 255) throw BMSX_RUNTIME_ERROR("Unsupported managed trace edge or reserved bytes.");
			type.edges.push_back({word(record), kind});
		}
		metadata.types.push_back(std::move(type));
	}
 std::unordered_map<u32, const Blua32ContractEntry*> signatureContracts;
 size_t cursor = manifest + 4;
 for (const auto& entry : metadata.contractManifest) {
  const u32 length = word(cursor + 4), contractBytes = word(cursor + 8);
  const size_t contractOffset = cursor + 16 + static_cast<size_t>(align(length, 4));
  if (entry.kind == 1) signatureContracts.emplace((imageAddress + static_cast<u32>(contractOffset)) | qualifier, &entry);
  cursor = contractOffset + static_cast<size_t>(align(contractBytes, 4));
 }
 for (u32 index = 0; index < header.signatureCount; ++index) {
  const u32 address = pointer(signatureDirectory + index * 4ull); const size_t offset = at(address, BLUA32_SIGNATURE_SIZE, 8);
  if (!addresses.insert(address).second) throw BMSX_RUNTIME_ERROR("Duplicate BLua32 signature or type address.");
  const u32 parameters = word(offset), results = word(offset + 4), effects = word(offset + 8), flags = word(offset + 12);
  const u32 parameterAddress = pointer(offset + 16), resultAddress = pointer(offset + 20);
  const size_t parameterOffset = table(parameterAddress, parameters, 8), resultOffset = table(resultAddress, results, 8);
  const u32 contractAddress = pointer(offset + 24), contractBytes = word(offset + 28);
  const auto found = signatureContracts.find(contractAddress);
  if (found == signatureContracts.end() || found->second->contractBytes.size() != contractBytes || names.contains(found->second->name))
   throw BMSX_RUNTIME_ERROR("BLua32 signature does not name one unique manifest contract.");
  const auto& entry = *found->second;
  const size_t contractOffset = at(contractAddress, contractBytes);
  const auto canonical = decodeBlua32SignatureContract(entry.name, bytes.subspan(contractOffset, contractBytes), true);
  if (canonical.effects != effects || (static_cast<u32>(canonical.variadic) | (static_cast<u32>(canonical.openResults) << 1)) != flags
   || canonical.parameters.size() != parameters || canonical.results.size() != results)
   throw BMSX_RUNTIME_ERROR("BLua32 signature header differs from its canonical contract.");
  Blua32SignatureDescriptor signature{address, entry.name, effects, canonical.variadic, canonical.openResults,
   parameterAddress, resultAddress, {}, {}, contractAddress, entry.contractBytes};
  for (u32 parameter = 0; parameter < parameters; ++parameter)
   signature.parameters.push_back(typeRef((imageAddress + static_cast<u32>(parameterOffset) + parameter * 8) | qualifier));
  for (u32 result = 0; result < results; ++result)
   signature.results.push_back(typeRef((imageAddress + static_cast<u32>(resultOffset) + result * 8) | qualifier));
  names.insert(entry.name); metadata.signatures.push_back(std::move(signature));
 }
 for (const auto& entry : metadata.contractManifest) {
  if (entry.kind == 1 || entry.kind == 3) {
   if (entry.ownerDomain != (system ? 0u : 1u) || !names.contains(entry.name)) throw BMSX_RUNTIME_ERROR("BLua32 export does not belong to this image.");
  } else if (system || entry.ownerDomain != 0 || names.contains(entry.name)) throw BMSX_RUNTIME_ERROR("Invalid BLua32 contract import owner.");
 }
	return metadata;
}

Blua32BoundMetadata bindBlua32ImageContracts(const Blua32ImageLayout& image, std::span<const Blua32RecordTypeImport> imports,
 std::span<const Blua32SignatureImport> signatureImports) {
 std::unordered_map<u32, std::string> byAddress, signaturesByAddress;
 for (const auto& type : image.types) byAddress.emplace(type.address, type.name);
 for (const auto& signature : image.signatures) signaturesByAddress.emplace(signature.address, signature.name);
 std::unordered_map<std::string, const Blua32RecordTypeImport*> importedByName;
 std::unordered_map<std::string, const Blua32SignatureImport*> signaturesByName;
 for (const auto& entry : imports) importedByName.emplace(entry.type.name, &entry);
 for (const auto& entry : signatureImports) signaturesByName.emplace(entry.signature.name, &entry);
 std::unordered_map<std::string, const Blua32ContractEntry*> exports;
 std::vector<const Blua32RecordType*> types; std::vector<const Blua32Signature*> signatures;
 std::vector<std::string> roots; std::unordered_set<std::string> importedNames;
 for (const auto& entry : image.contractManifest) {
  if (entry.kind == 3) { exports.emplace(entry.name, &entry); continue; }
  if (entry.kind == 4) {
   const auto found = importedByName.find(entry.name);
   if (found == importedByName.end() || found->second->contractBytes != entry.contractBytes)
    throw BMSX_RUNTIME_ERROR("BLua32 type import differs from the loaded System contract.");
   const auto& actual = *found->second;
   if (signaturesByAddress.contains(actual.address) || !byAddress.emplace(actual.address, actual.type.name).second)
    throw BMSX_RUNTIME_ERROR("BLua32 contract owners alias one address.");
   types.push_back(&actual.type); importedNames.insert(actual.type.name);
   if (actual.type.exported) roots.push_back(actual.type.name);
  } else if (entry.kind == 2) {
   const auto found = signaturesByName.find(entry.name);
   if (found == signaturesByName.end() || found->second->contractBytes != entry.contractBytes)
    throw BMSX_RUNTIME_ERROR("BLua32 signature import differs from the loaded System contract.");
   const auto& actual = *found->second;
   if (byAddress.contains(actual.address) || !signaturesByAddress.emplace(actual.address, actual.signature.name).second)
    throw BMSX_RUNTIME_ERROR("BLua32 contract owners alias one address.");
   signatures.push_back(&actual.signature); importedNames.insert(actual.signature.name); roots.push_back(actual.signature.name);
  }
 }
 if (contractClosure(imports, signatureImports, std::move(roots)) != importedNames)
  throw BMSX_RUNTIME_ERROR("BLua32 import manifest is not a complete reachable contract closure.");
 const auto bindType = [&](u32 kind, u32 detail) {
  const u32 baseKind = kind & ~BLUA32_TYPE_NULLABLE; std::string name;
  if (baseKind == 10 || baseKind == 11 || baseKind == 12 || baseKind == 13 || baseKind == 22) {
   const auto& addresses = baseKind == 10 ? signaturesByAddress : byAddress;
   const auto found = addresses.find(detail);
   if (found == addresses.end()) throw BMSX_RUNTIME_ERROR("BLua32 TypeRef is not bound to a declared contract owner.");
   name = found->second;
  }
  return Blua32TypeReference{kind, std::move(name)};
 };
 Blua32BoundMetadata own; own.types.reserve(image.types.size()); own.signatures.reserve(image.signatures.size());
 for (const auto& descriptor : image.types) {
  Blua32RecordType type{descriptor.name, descriptor.descriptorKind, descriptor.bodyBytes, descriptor.alignment, descriptor.stride,
   {}, descriptor.edges, exports.contains(descriptor.name), {}, descriptor.fixedLength};
  if (descriptor.elementType) type.elementType = bindType(descriptor.elementType->kind, descriptor.elementType->detail);
  for (const auto& field : descriptor.fields) type.fields.push_back({field.name, field.offset, bindType(field.kind, field.detail)});
  auto contract = encodeBlua32TypeContract(type);
  if (type.exported && exports.at(type.name)->contractBytes != contract) throw BMSX_RUNTIME_ERROR("BLua32 public contract differs from its physical descriptor.");
  own.types.push_back({std::move(type), descriptor.address, std::move(contract)}); types.push_back(&own.types.back().type);
 }
 for (const auto& descriptor : image.signatures) {
  Blua32Signature signature{descriptor.name, {}, {}, descriptor.effects, descriptor.variadic, descriptor.openResults, true};
  for (const auto& ref : descriptor.parameters) signature.parameters.push_back(bindType(ref.kind, ref.detail));
  for (const auto& ref : descriptor.results) signature.results.push_back(bindType(ref.kind, ref.detail));
  auto contract = encodeBlua32SignatureContract(signature);
  if (contract != descriptor.contractBytes) throw BMSX_RUNTIME_ERROR("BLua32 signature contract differs from its physical type references.");
  own.signatures.push_back({std::move(signature), descriptor.address, std::move(contract)}); signatures.push_back(&own.signatures.back().signature);
 }
 validateBlua32TypeLayouts(types); validateBlua32Signatures(signatures, types);
 for (const auto& constant : image.constants) {
  if (const auto* descriptor = std::get_if<Blua32TypeDescriptorConstant>(&constant); descriptor && !byAddress.contains(descriptor->address))
   throw BMSX_RUNTIME_ERROR("BLua32 TypeId constant is not bound to a declared descriptor owner.");
  if (const auto* signature = std::get_if<Blua32SignatureDescriptorConstant>(&constant); signature && !signaturesByAddress.contains(signature->address))
   throw BMSX_RUNTIME_ERROR("BLua32 SignatureId constant is not bound to a declared signature owner.");
 }
 return own;
}

void assertRetainedBlua32Types(const Blua32ImageLayout& before, const Blua32ImageLayout& after) {
 if (before.signatures.size() != after.signatures.size()) throw BMSX_RUNTIME_ERROR("Hot Resume needs a restart to change the retained signature directory.");
 for (size_t index = 0; index < before.signatures.size(); ++index)
  if (before.signatures[index].address != after.signatures[index].address || before.signatures[index].name != after.signatures[index].name)
   throw BMSX_RUNTIME_ERROR("Hot Resume cannot relocate a live SignatureId.");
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
