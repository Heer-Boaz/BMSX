#pragma once

#include "common/primitives.h"
#include "spec/blua32/type_format.h"
#include "spec/blua32/execution_domain.h"
#include <span>
#include <optional>

namespace bmsx {

struct Blua32TypeReference { u32 kind; std::string name; };
struct Blua32RecordField { std::string name; u32 offset; Blua32TypeReference type; };
struct Blua32TypeEdge {
	u32 offset, kind;
	bool operator==(const Blua32TypeEdge&) const = default;
};
struct Blua32RecordType {
	std::string name;
	u32 descriptorKind, bodyBytes, alignment, stride;
	std::vector<Blua32RecordField> fields;
	std::vector<Blua32TypeEdge> edges;
	bool exported;
	std::optional<Blua32TypeReference> elementType;
	std::optional<u32> fixedLength;
};
struct Blua32TypeField {
	std::string name;
	u32 nameAddress, typeRefAddress, offset, kind, detail;
};
struct Blua32PhysicalTypeReference { u32 kind, detail; };
struct Blua32TypeDescriptor {
	u32 address, descriptorKind, bodyBytes, alignment, stride;
	std::string name;
	u32 nameAddress, fieldTableAddress, edgeTableAddress;
	std::vector<Blua32TypeField> fields;
	std::vector<Blua32TypeEdge> edges;
	u32 elementTypeRefAddress = 0;
	std::optional<Blua32PhysicalTypeReference> elementType;
	std::optional<u32> fixedLength;
};
struct Blua32ContractEntry {
	u32 kind, ownerDomain;
	std::string name;
	std::vector<u8> contractBytes;
};
struct Blua32TypeImageHeader {
	u32 typeDirectoryAddress = 0, typeCount = 0;
	u32 signatureDirectoryAddress = 0, signatureCount = 0;
	u32 contractManifestAddress = 0, contractManifestByteCount = 0;
};
struct Blua32Signature {
 std::string name;
 std::vector<Blua32TypeReference> parameters, results;
 u32 effects;
 bool variadic, openResults, exported;
};
struct Blua32SignatureDescriptor {
 u32 address;
 std::string name;
 u32 effects;
 bool variadic, openResults;
 u32 parameterTypeRefsAddress, resultTypeRefsAddress;
 std::vector<Blua32PhysicalTypeReference> parameters, results;
 u32 contractAddress;
 std::vector<u8> contractBytes;
};
struct Blua32SignatureImport {
 Blua32Signature signature;
 u32 address;
 std::vector<u8> contractBytes;
};
struct Blua32TypeMetadata {
 std::vector<Blua32SignatureDescriptor> signatures;
	std::vector<Blua32TypeDescriptor> types;
	std::vector<Blua32ContractEntry> contractManifest;
	struct Range { u32 address, byteCount; };
	std::vector<Range> typeMetadataRanges;
};
struct Blua32RecordTypeImport {
	Blua32RecordType type;
	u32 address;
	std::vector<u8> contractBytes;
};
struct Blua32BoundMetadata { std::vector<Blua32RecordTypeImport> types; std::vector<Blua32SignatureImport> signatures; };
struct Blua32ImageLayout;

std::vector<u8> encodeBlua32TypeContract(const Blua32RecordType& type);
Blua32RecordType decodeBlua32TypeContract(std::string name, std::span<const u8> bytes, bool exported);
void validateBlua32TypeLayouts(std::span<const Blua32RecordType* const> types);
Blua32TypeMetadata readBlua32TypeMetadata(std::span<const u8> bytes, u32 imageAddress, const Blua32TypeImageHeader& header, ExecutionDomainId domain);
u32 expandedBlua32Effects(u32 effects);
std::vector<u8> encodeBlua32SignatureContract(const Blua32Signature& signature);
Blua32Signature decodeBlua32SignatureContract(std::string name, std::span<const u8> bytes, bool exported);
void validateBlua32Signatures(std::span<const Blua32Signature* const> signatures, std::span<const Blua32RecordType* const> types);
Blua32BoundMetadata bindBlua32ImageContracts(const Blua32ImageLayout& image, std::span<const Blua32RecordTypeImport> imports, std::span<const Blua32SignatureImport> signatures = {});
void assertRetainedBlua32Types(const Blua32ImageLayout& before, const Blua32ImageLayout& after);

} // namespace bmsx
