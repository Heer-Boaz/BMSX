#include "machine/cpu/cpu.h"
#include "machine/cpu/frames/upvalue.h"

#include "common/endian.h"
#include "spec/blua32/image_format.h"

namespace bmsx {

// lj_parse.c fs_finish: a prototype is one heap object holding its header,
// bytecode, constants and upvalue list, in the layout of a ROM prototype.
// `description` is the BIOS compiler's { words, kgc, kn, uv, numparams }: kgc
// holds strings and child descriptions. Children are built first and stay
// local roots until this prototype names them.
u32 CPU::buildPrototype(Value description) {
	auto roots = acquireLocalRoots();
	const size_t firstChild = m_localRoots.size();
	const TableRecord source(m_heap, valuePayload(description));
	const u32 words = valuePayload(source.get(valueInteger(1))), kgc = valuePayload(source.get(valueInteger(2)));
	const u32 kn = valuePayload(source.get(valueInteger(3))), uv = valuePayload(source.get(valueInteger(4)));
	const u32 sizebc = TableRecord::length(m_heap, words), sizekgc = TableRecord::length(m_heap, kgc);
	const u32 sizekn = TableRecord::length(m_heap, kn), sizeuv = TableRecord::length(m_heap, uv);
	for (u32 index = 0; index < sizekgc; ++index) {
		const Value constant = TableRecord(m_heap, kgc).get(valueInteger(index + 1));
		if (valueIsTable(constant)) trackLocalRoot(valueFromTag(ValueTag::Proto, buildPrototype(constant)));
	}
	const auto layout = blua32ProtoLayout(sizebc, sizekgc, sizekn, sizeuv);
	const u32 address = m_luaHeap.allocateRecord(layout.sizept, true, 0, 0);
	const u32 offset = address & RAM_RECORD_WORD_MASK;
	u8* const proto = m_memory.ramData() + offset;
	const u32 header = valuePayload(TableRecord(m_heap, words).get(valueInteger(1)));
	writeLE32(proto, static_cast<u32>(ValueTag::Proto) | (static_cast<u32>(m_heap.white()) << 8));
	writeLE32(proto + GC_RECORD_LINK, 0u);
	proto[BLUA32_PROTO_NUMPARAMS_OFFSET] = static_cast<u8>(valuePayload(source.get(valueInteger(5))));
	proto[BLUA32_PROTO_FRAMESIZE_OFFSET] = static_cast<u8>(instructionA(header));
	writeLE32(proto + BLUA32_PROTO_SIZEBC_OFFSET, sizebc);
	writeLE32(proto + BLUA32_PROTO_GCLIST_OFFSET, 0u);
	writeLE32(proto + BLUA32_PROTO_K_OFFSET, address + layout.k);
	writeLE32(proto + BLUA32_PROTO_UV_OFFSET, address + layout.uv);
	writeLE32(proto + BLUA32_PROTO_SIZEKGC_OFFSET, sizekgc);
	writeLE32(proto + BLUA32_PROTO_SIZEKN_OFFSET, sizekn);
	writeLE32(proto + BLUA32_PROTO_SIZEPT_OFFSET, layout.sizept);
	proto[BLUA32_PROTO_SIZEUV_OFFSET] = static_cast<u8>(sizeuv);
	proto[BLUA32_PROTO_FLAGS_OFFSET] = instructionOp(header) == static_cast<u8>(Bc::FUNCV) ? BLUA32_PROTO_VARARG : 0u;
	for (u32 index = 0; index < sizebc; ++index)
		writeLE32(proto + BLUA32_PROTO_SIZE + INSTRUCTION_BYTES * index, valuePayload(TableRecord(m_heap, words).get(valueInteger(index + 1))));
	size_t child = firstChild;
	for (u32 index = 0; index < sizekgc; ++index) {
		const Value constant = TableRecord(m_heap, kgc).get(valueInteger(index + 1));
		writeLE32(proto + layout.k - BLUA32_KGC_SIZE * (index + 1u), valuePayload(valueIsTable(constant) ? m_localRoots[child++] : constant));
	}
	for (u32 index = 0; index < sizekn; ++index)
		reinterpret_cast<Value*>(proto + layout.k)[index] = TableRecord(m_heap, kn).get(valueInteger(index + 1));
	for (u32 index = 0; index < sizeuv; ++index)
		writeLE16(proto + layout.uv + BLUA32_UV_SIZE * index, static_cast<u16>(valuePayload(TableRecord(m_heap, uv).get(valueInteger(index + 1)))));
	m_memory.invalidateRamWrite(offset, layout.sizept);
	m_heap.publishObject(address);
	return address;
}

// __bmsx_closure(description, upvalues): lua_load. Builds the prototypes and
// returns the root function, its upvalues closed over `upvalues` in order
// (lua_load sets _ENV the same way).
void CPU::runBuiltinClosure(BuiltinArgsView args, BuiltinResults& out) {
	const Value proto = valueFromTag(ValueTag::Proto, buildPrototype(args[0]));
	trackLocalRoot(proto);
	const u32 upvalues = valuePayload(args[1]);
	const u32 count = TableRecord::length(m_heap, upvalues);
	const u32 closure = allocateClosure(valuePayload(proto) + BLUA32_PROTO_SIZE, count, proto);
	const Value function = valueClosure(closure);
	trackLocalRoot(function);
	for (u32 index = 0; index < count; ++index) {
		const u32 cell = Upvalue::closed(m_heap, TableRecord(m_heap, upvalues).get(valueInteger(index + 1)), function);
		ClosureRecord::setCaptureAddress(m_memory, closure, index, cell);
	}
	out.push(function);
}

} // namespace bmsx
