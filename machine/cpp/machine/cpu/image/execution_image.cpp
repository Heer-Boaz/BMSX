#include "machine/cpu/image/execution_image.h"

#include "common/endian.h"
#include "machine/cpu/frames/call_state.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/bytecode.h"
#include "spec/blua32/cop0.h"

#include <algorithm>
#include <new>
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

// lj_bcread.c bcread_proto/bcread_bytecode. The K array already lives
// in the image (or a load() pool); only the dispatch words are private.
PreparedCode::Function PreparedCode::create(u32 record, const FunctionEntry& entry,
	const Value* pool, u32 poolCell, ExecutionDomainId domain) {
	void* storage = ::operator new(sizeof(PreparedCode) + entry.codeByteCount);
	auto* code = ::new (storage) PreparedCode;
	code->entry = entry;
	code->functionAddress = record;
	code->poolCell = poolCell;
	code->executionDomainId = domain;
	code->constants = entry.constantCount ? pool + entry.constantBase : nullptr;
#ifdef BMSX_ARM32_DISPATCH
	code->framePcBias = reinterpret_cast<uintptr_t>(code->words()) - (entry.codeAddress | FRAME_MARK);
#endif
	const auto op = entry.flags & BLUA32_FUNCTION_VARARG ? DispatchOp::IFUNCV : DispatchOp::IFUNCF;
	code->header = instructionAD(dispatchByte(op), entry.registerCapacity(), 0);
	std::fill_n(code->words(), code->length(), u32{dispatchByte(DispatchOp::Refresh)});
	return Function(&code->header);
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
	result.pcs = records.data();
	result.records = result.pcs + count * BLUA32_LFUNC_SIZE;
	std::vector<u32> order(count);
	const u8* record = result.records;
	for (u32 index = 0; index < count; ++index, record += BLUA32_PROTOTYPE_SIZE) {
		const u32 recordAddress = table + index * BLUA32_LFUNC_SIZE;
		const auto entry = FunctionEntry::fromRecord(record, result.pc(recordAddress));
		const u32 start = entry.codeAddress;
		const u32 size = entry.codeByteCount;
		if (start < text || size == 0u || size > textBytes - (start - text)
			|| ((start | size) & (INSTRUCTION_BYTES - 1u)) != 0u)
			return imageFault(fault, recordAddress, "BLua32 published function has an invalid TEXT extent.");
		if (entry.constantBase > constantCount || entry.constantCount > constantCount - entry.constantBase)
			return imageFault(fault, recordAddress, "BLua32 function constant range is invalid.");
		order[index] = index;
	}

	// Sorting is needed only for TEXT validation. Aliases share an
	// extent, not necessarily constants, parameters or stack bounds.
	const auto* bytes = result.records;
	std::ranges::sort(order, [bytes, pcs = result.pcs](u32 a, u32 b) {
		const u32 x = readLE32(pcs + a * BLUA32_LFUNC_SIZE);
		const u32 y = readLE32(pcs + b * BLUA32_LFUNC_SIZE);
		return x == y ? readLE32(bytes + a * BLUA32_PROTOTYPE_SIZE + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET)
			< readLE32(bytes + b * BLUA32_PROTOTYPE_SIZE + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET) : x < y;
	});
	u32 previousStart = text, previousEnd = text;
	for (u32 index : order) {
		const u32 start = result.pc(table + index * BLUA32_LFUNC_SIZE);
		const u32 end = start + readLE32(bytes + index * BLUA32_PROTOTYPE_SIZE + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET);
		if (start == previousStart && end == previousEnd) continue;
		const u32 recordAddress = table + index * BLUA32_LFUNC_SIZE;
		if (start < previousEnd)
			return imageFault(fault, recordAddress, "BLua32 function TEXT extents overlap.");
		if (const char* error = blua32ControlFlowError(code.data() + (start - text), start, end))
			return imageFault(fault, recordAddress, error);
		previousStart = start;
		previousEnd = end;
	}
	result.functions.resize(count);
	return result;
}


const u8* Blua32RomFunctionDirectory::findRecord(u32 address) const {
	const u32 offset = address - tableAddress;
	if (offset >= functions.size() * BLUA32_LFUNC_SIZE || offset % BLUA32_LFUNC_SIZE) return nullptr;
	return records + (offset / BLUA32_LFUNC_SIZE) * BLUA32_PROTOTYPE_SIZE;
}

u32 fixedRegisterExtent(OpCode op, int a, int b, int c) {
	switch (op) {
		// The operation owns its dynamic window.
		case OpCode::CALL:
			return 0;
		case OpCode::CALLT:
			// BC_CALLT copies the complete argument list, not just formals.
			return static_cast<u32>(a + std::max(b, 1));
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
bool constantIsString(const PreparedCode& code, u32 k) {
	return k < code.entry.constantCount && valueTag(code.constants[k]) == ValueTag::String;
}
} // namespace

u32 verifyInstructionWord(const Blua32ExecutionImage& image, const PreparedCode& code, u32 word, u32 pc) {
	const u8 op = instructionOp(word);
	if (op >= BC_COUNT) return withDispatchOp(word, dispatchByte(DispatchOp::ReservedInstruction));
	const u32 invalid = withDispatchOp(word, dispatchByte(DispatchOp::InvalidImageOperand));
	// ROM extents are checked at publication; RAM text fits in a delta link.
	const u32 next = pc + INSTRUCTION_BYTES;
	if (bcHasJump(op)) {
		const u32 target = instructionJumpTarget(pc, word);
		if (target < code.entry.codeAddress || target >= code.endPc()) return invalid;
	}
	if ((!bcEndsFlow(op) && next >= code.endPc()) || (bcSkipsNext(op) && next + INSTRUCTION_BYTES >= code.endPc())) return invalid;
	const u32 count = code.entry.constantCount, b = instructionB(word), c = instructionC(word), d = instructionD(word);
	if (op >= BC_ARITH_FIRST_VK && op < BC_ARITH_FIRST_VV + BC_ARITH_COUNT) {
		if ((op < BC_ARITH_FIRST_KV && c >= count) || (op >= BC_ARITH_FIRST_KV && op < BC_ARITH_FIRST_VV && b >= count)) return invalid;
	} else if (op >= BC_COMPARE_FIRST_VK && op < BC_COMPARE_FIRST_VV + BC_COMPARE_COUNT) {
		if ((op < BC_COMPARE_FIRST_KV && c >= count) || (op >= BC_COMPARE_FIRST_KV && op < BC_COMPARE_FIRST_VV && b >= count)) return invalid;
	} else switch (static_cast<Bc>(op)) {
		case Bc::LOADK: if (d >= count) return invalid; break;
		case Bc::GETFIELD: case Bc::SELF: if (!constantIsString(code, c)) return invalid; break;
		case Bc::SETFIELD: if (!constantIsString(code, b)) return invalid; break;
		case Bc::SETFIELDK: if (!constantIsString(code, b) || c >= count) return invalid; break;
		case Bc::SETTK: case Bc::SETIK: if (c >= count) return invalid; break;
		case Bc::CLOSURE:
			if (d >= count || valueTag(code.constants[d]) != ValueTag::Integer) return invalid;
			break;
		// lj_parse.c gives TDUP a template constant: here the template's ordinal.
		case Bc::TDUP:
			if (d >= count || valueTag(code.constants[d]) != ValueTag::Integer
				|| valuePayload(code.constants[d]) >= image.tableTemplates.size()) return invalid;
			break;
		case Bc::GETGL: case Bc::SETGL: if (d >= image.globalSlotCount) return invalid; break;
		case Bc::GETSGL: case Bc::SETSGL: if (d >= image.systemGlobalSlotCount) return invalid; break;
		case Bc::ISNEXT: if (instructionA(word) < 3u) return invalid; break;
		// CALL's operand layout: two arguments, at least one result.
		case Bc::ITERN: if (instructionA(word) < 3u || b != 3u || c < 2u) return invalid; break;
		default: break;
	}
	const auto operation = decodeOperation(word, pc, 0);
	const u32 extent = op == static_cast<u8>(Bc::CLOSUREREG) ? std::max(instructionA(word), d) + 1u
		: fixedRegisterExtent(operation.op, operation.a, operation.b, operation.c);
	return extent > instructionA(code.header) ? invalid : word;
}

} // namespace bmsx
