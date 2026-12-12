#include "machine/cpu/execution_image.h"

#include "common/endian.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/bytecode.h"
#include "spec/blua32/cop0.h"

#include <algorithm>
#include <numeric>
#include <utility>

namespace bmsx {

const char* blua32ControlFlowError(const u8* words, u32 firstPc, u32 endPc) {
	if (endPc - firstPc > MAX_FUNCTION_INSTRUCTIONS * INSTRUCTION_BYTES) return "BLua32 function is longer than a frame link can address.";
	for (u32 pc = firstPc; pc < endPc; pc += INSTRUCTION_BYTES, words += INSTRUCTION_BYTES) {
		const u32 word = readLE32(words);
		const u8 op = instructionOp(word);
		if (op >= BC_COUNT) continue;
		if (bcHasJump(op)) {
			const u32 target = instructionJumpTarget(pc, word);
			if (target < firstPc || target >= endPc) return "BLua32 branch target is not an instruction in its function.";
		}
		if (!bcEndsFlow(op) && pc + INSTRUCTION_BYTES >= endPc) return "BLua32 function falls through the end of its TEXT extent.";
		if (bcSkipsNext(op) && pc + 2u * INSTRUCTION_BYTES >= endPc) return "BLua32 comparison skips past the end of its function.";
	}
	return nullptr;
}

u8 PreparedCode::cycles(u32 index) const {
	const u8 op = instructionOp(base[index]);
	if (op < BC_COUNT) return BC_CYCLES[op];
	if (op == dispatchByte(DispatchOp::ReservedInstruction)) return 0;
	return BC_CYCLES[source[index * INSTRUCTION_BYTES]];
}

std::unique_ptr<PreparedCode> PreparedCode::create(u32 functionAddress, const FunctionEntry& entry,
	u32 constantBase, u32 constantCount, i32 version, const u8* source) {
	auto code = std::make_unique<PreparedCode>(PreparedCode{
		functionAddress, entry.codeAddress, entry.codeAddress + entry.codeByteCount, entry,
		entry.registerCapacity(), constantBase, constantCount, version, source, {}, {},
	});
	const u32 length = code->length();
	code->base = std::make_unique<u32[]>(length);
	code->words = std::make_unique<u32[]>(length);
	std::fill_n(code->words.get(), length, u32{dispatchByte(DispatchOp::Refresh)});
	return code;
}

namespace {
std::nullopt_t imageFault(ExecutionImageFault& fault, u32 address, const char* reason) {
	fault.address = address;
	fault.reason = reason;
	return std::nullopt;
}
} // namespace

std::optional<Blua32RomFunctionDirectory> Blua32RomFunctionDirectory::read(const Memory& memory,
	ExecutionDomainId domain, const u8* header, u32 constantCount, u32 imageAddress, ExecutionImageFault& fault) {
	Blua32RomFunctionDirectory result;
	const u32 count = readLE32(header + BLUA32_IMAGE_FUNCTION_COUNT_OFFSET);
	if (count == 0u) return imageFault(fault, imageAddress, "A BLua32 function image has no function directory.");

	const u32 table = readLE32(header + BLUA32_IMAGE_FUNCTION_TABLE_ADDRESS_OFFSET);
	const u32 text = readLE32(header + BLUA32_IMAGE_TEXT_ADDRESS_OFFSET);
	const u32 textBytes = readLE32(header + BLUA32_IMAGE_TEXT_BYTE_COUNT_OFFSET);
	const bool system = domain == SYSTEM_EXECUTION_DOMAIN_ID;
	const u32 romBase = system ? SYSTEM_ROM_BASE : CART_ROM_BASE;
	const u32 romSize = system ? SYSTEM_ROM_SIZE : CART_ROM_SIZE;

	Span<const u8> code;
	if (((text | textBytes) & (INSTRUCTION_BYTES - 1u)) != 0u || textBytes == 0u
		|| !ownsAddress(domain, text) || textBytes > romSize - (text - romBase)
		|| !memory.bindRomByteView(text, textBytes, code))
		return imageFault(fault, imageAddress, "BLua32 published TEXT is not backed by the image's ROM.");

	Span<const u8> records;
	if ((table & (BLUA32_FUNCTION_ALIGNMENT - 1u)) != 0u || !ownsAddress(domain, table)
		|| count > (romSize - (table - romBase)) / BLUA32_FUNCTION_RECORD_SIZE
		|| !memory.bindRomByteView(table, count * BLUA32_FUNCTION_RECORD_SIZE, records))
		return imageFault(fault, imageAddress, "BLua32 function directory is not backed by the image's ROM.");

	result.tableAddress = table;
	result.textAddress = text;
	result.text = code.data();
	result.versions.reserve(count);
	const u8* record = records.data();
	for (u32 index = 0; index < count; ++index, record += BLUA32_FUNCTION_RECORD_SIZE) {
		const u32 recordAddress = table + index * BLUA32_FUNCTION_RECORD_SIZE;
		const auto entry = FunctionEntry::fromRom(record);
		const u32 start = entry.codeAddress;
		const u32 size = entry.codeByteCount;
		if (start < text || size == 0u || size > textBytes - (start - text)
			|| ((start | size) & (INSTRUCTION_BYTES - 1u)) != 0u)
			return imageFault(fault, recordAddress, "BLua32 published function has an invalid TEXT extent.");
		const u32 constants = readLE32(record + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET);
		const u32 constantTotal = readLE32(record + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET);
		if (constants > constantCount || constantTotal > constantCount - constants)
			return imageFault(fault, recordAddress, "BLua32 function constant range is invalid.");
		result.versions.push_back({entry, start + size,
			readLE32(record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET),
			readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET), constants, constantTotal});
		const auto limits = readLE32(record + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET);
		if (limits) {
			auto& version = result.versions.back();
			const u64 address = u64(version.upvalueTableAddress) + u64(version.upvalueCount) * BLUA32_UPVALUE_RECORD_SIZE;
			const u64 bytes = u64(limits) * blua32SlotLimitRecordBytes(size, entry.maxStack);
			Span<const u8> view;
			if (address < romBase || address + bytes > u64(romBase) + romSize
				|| !memory.bindRomByteView(address, bytes, view))
				return imageFault(fault, recordAddress, "BLua32 slot limits are not backed by the function image.");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			version.slotLimits = view;
#endif
		}
	}

	// Keep the original record order. The sorted index names one record per
	// distinct extent and refers back to the same version storage.
	auto& order = result.codeOrder;
	order.resize(count);
	std::iota(order.begin(), order.end(), 0u);
	const auto& versions = result.versions;
	std::ranges::sort(order, [&](u32 a, u32 b) {
		const auto& x = versions[a];
		const auto& y = versions[b];
		return x.entry.codeAddress == y.entry.codeAddress ? x.endPc < y.endPc : x.entry.codeAddress < y.entry.codeAddress;
	});
	order.erase(std::ranges::unique(order, [&](u32 a, u32 b) {
		return versions[a].entry.codeAddress == versions[b].entry.codeAddress && versions[a].endPc == versions[b].endPc;
	}).begin(), order.end());
	u32 previousEnd = text;
	for (u32 index : order) {
		const auto& version = versions[index];
		const u32 recordAddress = table + index * BLUA32_FUNCTION_RECORD_SIZE;
		if (version.entry.codeAddress < previousEnd)
			return imageFault(fault, recordAddress, "BLua32 function TEXT extents overlap.");
		previousEnd = version.endPc;
		if (const char* error = blua32ControlFlowError(code.data() + (version.entry.codeAddress - text), version.entry.codeAddress, version.endPc))
			return imageFault(fault, recordAddress, error);
	}
	result.prepared.resize(count);
	return std::optional<Blua32RomFunctionDirectory>(std::move(result));
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
std::optional<u32> Blua32RomFunctionVersion::liveSlotsAfter(u32 pc) const {
	const u32 word = (pc - entry.codeAddress) / INSTRUCTION_BYTES;
	const auto stride = blua32SlotLimitRecordBytes(endPc - entry.codeAddress, entry.maxStack);
	size_t lo = 0, hi = slotLimits.size() / stride;
	while (lo < hi) {
		const size_t mid = lo + (hi - lo) / 2;
		const auto* row = slotLimits.data() + mid * stride;
		const auto key = readLE32(row);
		const auto offset = stride == 4 ? key >> 16 : key;
		if (offset == word) return stride == 4 ? key & 0xffffu : readLE32(row + sizeof(u32));
		if (offset < word) lo = mid + 1;
		else hi = mid;
	}
	return std::nullopt;
}
#endif

i32 Blua32RomFunctionDirectory::versionIndex(u32 record) const {
	const u32 offset = record - tableAddress;
	if (record < tableAddress || offset % BLUA32_FUNCTION_RECORD_SIZE != 0u
		|| offset / BLUA32_FUNCTION_RECORD_SIZE >= versions.size()) return -1;
	return static_cast<i32>(offset / BLUA32_FUNCTION_RECORD_SIZE);
}

const Blua32RomFunctionVersion* Blua32RomFunctionDirectory::atPc(u32 pc) const {
	const auto it = std::ranges::upper_bound(codeOrder, pc, {}, [&](u32 index) { return versions[index].entry.codeAddress; });
	if (it == codeOrder.begin()) return nullptr;
	const auto& version = versions[*(it - 1)];
	return version.contains(pc) ? &version : nullptr;
}

u32 fixedRegisterExtent(OpCode op, int a, int b, int c) {
	switch (op) {
		// The operation owns its dynamic window.
		case OpCode::CALL:
			return 0;
		case OpCode::CLOSURE:
			return static_cast<u32>(c != 0 ? std::max(a, b) + 1 : a + 1);
		case OpCode::FORPREP: case OpCode::FORLOOP: return static_cast<u32>(a + 3);
		// A generic for's iterator, state and closing value lie below its control A.
		case OpCode::ISNEXT: case OpCode::ITERL: return static_cast<u32>(a + 1);
		// The iterator call's window A..A+2 holds the C-1 results.
		case OpCode::ITERN: return static_cast<u32>(std::max(a + 3, a + c - 1));
		case OpCode::STORE_MEM_D:
			return static_cast<u32>(std::max(a, b) + 1);
		case OpCode::STORE_MEM_WORDS:
			return static_cast<u32>(std::max(b + 1, a + c));
		case OpCode::MFC0:
			return cop0FieldImplemented(b) ? static_cast<u32>(a + 1) : 0u;
		case OpCode::LOADNIL:
			return b == 0 ? 0u : static_cast<u32>(a + b);
		case OpCode::CONCATN:
			return static_cast<u32>(c == 0 ? a + 1 : std::max(a + 1, b + c));
		default: break;
	}
	const u8 reads = OPCODE_SCALAR_REGISTER_READS[static_cast<u8>(op)];
	int end = ((reads & REGISTER_OPERAND_A) || OPCODE_WRITES_REGISTER_A[static_cast<u8>(op)]) ? a + 1 : 0;
	if ((reads & REGISTER_OPERAND_B) && b >= 0) end = std::max(end, b + 1);
	if ((reads & REGISTER_OPERAND_C) && c >= 0) end = std::max(end, c + 1);
	if (op == OpCode::SELF) end = std::max(end, a + 2);
	return static_cast<u32>(end);
}

namespace {
bool constantIsString(const Blua32ExecutionImage& image, const PreparedCode& code, u32 k) {
	return k < code.constantCount && image.constPool.tag(code.constantBase + k) == ValueTag::String;
}
} // namespace

u32 verifyInstructionWord(const Blua32ExecutionImage& image, const PreparedCode& code, u32 word, u32 pc) {
	const u8 op = instructionOp(word);
	if (op >= BC_COUNT) return withDispatchOp(word, dispatchByte(DispatchOp::ReservedInstruction));
	const u32 invalid = withDispatchOp(word, dispatchByte(DispatchOp::InvalidImageOperand));
	// Control stays inside the function (load-time checked for ROM, per word for RAM code),
	// and inside the part of it a frame link can name.
	if (pc - code.firstPc >= MAX_FUNCTION_INSTRUCTIONS * INSTRUCTION_BYTES) return invalid;
	const u32 next = pc + INSTRUCTION_BYTES;
	if (bcHasJump(op)) {
		const u32 target = instructionJumpTarget(pc, word);
		if (target < code.firstPc || target >= code.endPc) return invalid;
	}
	if ((!bcEndsFlow(op) && next >= code.endPc) || (bcSkipsNext(op) && next + INSTRUCTION_BYTES >= code.endPc)) return invalid;
	const u32 count = code.constantCount, b = instructionB(word), c = instructionC(word), d = instructionD(word);
	if (op >= BC_ARITH_FIRST_VK && op < BC_ARITH_FIRST_VV + BC_ARITH_COUNT) {
		if ((op < BC_ARITH_FIRST_KV && c >= count) || (op >= BC_ARITH_FIRST_KV && op < BC_ARITH_FIRST_VV && b >= count)) return invalid;
	} else if (op >= BC_COMPARE_FIRST_VK && op < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT) {
		if ((op < BC_COMPARE_FIRST_KV && c >= count) || (op >= BC_COMPARE_FIRST_KV && op < BC_COMPARE_FIRST_VV && b >= count)) return invalid;
	} else switch (static_cast<Bc>(op)) {
		case Bc::LOADK: if (d >= count) return invalid; break;
		case Bc::GETFIELD: case Bc::SELF: if (!constantIsString(image, code, c)) return invalid; break;
		case Bc::SETFIELD: if (!constantIsString(image, code, b)) return invalid; break;
		case Bc::SETFIELDK: if (!constantIsString(image, code, b) || c >= count) return invalid; break;
		case Bc::SETTK: case Bc::SETIK: if (c >= count) return invalid; break;
		case Bc::CLOSURE:
			if (d >= count || image.constPool.tag(code.constantBase + d) != ValueTag::Integer) return invalid;
			break;
		// lj_parse.c gives TDUP a template constant: here the template's ordinal.
		case Bc::TDUP:
			if (d >= count || image.constPool.tag(code.constantBase + d) != ValueTag::Integer
				|| image.constPool.payload(code.constantBase + d) >= image.tableTemplates.size()) return invalid;
			break;
		case Bc::GETGL: case Bc::SETGL: if (d >= image.globalSlotCount) return invalid; break;
		case Bc::GETSGL: case Bc::SETSGL: if (d >= image.systemGlobalSlotCount) return invalid; break;
		case Bc::ISNEXT: if (instructionA(word) < 3u) return invalid; break;
		// CALL's operand layout: two arguments, at least one result.
		case Bc::ITERN: if (instructionA(word) < 3u || b != 3u || c < 2u) return invalid; break;
		default: break;
	}
	const auto operation = decodeOperation(word, pc, code.constantBase);
	const u32 extent = op == static_cast<u8>(Bc::CLOSUREREG) ? std::max(instructionA(word), d) + 1u
		: fixedRegisterExtent(operation.op, operation.a, operation.b, operation.c);
	return extent > code.capacity ? invalid : word;
}

} // namespace bmsx
