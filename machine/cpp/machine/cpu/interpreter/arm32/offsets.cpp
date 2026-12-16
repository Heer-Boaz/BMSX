// Compiled to text by the target compiler, never linked or run. The native
// DynASM build must use the target's layout, symbols and instruction tariffs.
#include "machine/cpu/cpu.h"
#include "machine/cpu/builtins/string_library.h"
#include "machine/cpu/interpreter/numeric_for.h"
#include "machine/cpu/frames/upvalue.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/pow.h"
#include "spec/blua32/transcendental.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

void ScalarWindow::emitOffsets() {
	static_assert(std::endian::native == std::endian::little && sizeof(Value) == 8);
	static_assert(GC_RECORD_SHIFT == 3 && MAIN_RAM_SIZE == (1u << 22) && RAM_BASE % MAIN_RAM_SIZE == 0);
	static_assert(HISTORY_PAGE_BYTE_SHIFT == 10);
	static_assert(RAM_RECORD_WORD_MASK == 0x3ffffc);
	static_assert(FRAME_LINK_SLOT_SHIFT == 2 && FRAME_LINK_INDEX_SHIFT == 10);
	static_assert(INSTRUCTION_JUMP_BIAS == 0x8000 && INSTRUCTION_BYTES == 4);
	static_assert(BLUA32_KGC_SIZE == 4 && TNEW_ARRAY_BITS == 11);

	// Handlers that join one body charge one tariff.
#define SAME_COST(a, b) static_assert(BC_CYCLES[u8(Bc::a)] == BC_CYCLES[u8(Bc::b)])
	SAME_COST(UNM, BNOT);
	SAME_COST(TGETV, TGETS); SAME_COST(TGETV, TGETB);
	SAME_COST(TSETV, TSETS); SAME_COST(TSETV, TSETB);
	SAME_COST(CALL, CALLM); SAME_COST(CALL, CALLT); SAME_COST(CALL, CALLMT);
	SAME_COST(RET, RETM); SAME_COST(RET, RET0); SAME_COST(RET, RET1);
	SAME_COST(USETV, USETS); SAME_COST(USETV, USETN); SAME_COST(USETV, USETP);
#undef SAME_COST

	// Bind assembly constants to the compiler's target layout and tariffs.
#define EQU(name, value) asm volatile("#define " #name " %c0" :: "i" (value))
	static_assert(offsetof(ArmState, window) == 0);
	constexpr int dispatch = offsetof(ArmState, dispatch);
	EQU(dispatch_offset, dispatch);
#define WINDOW(name) (static_cast<int>(offsetof(ScalarWindow, name)) - dispatch)
#define FIELD(name) EQU(run_##name, WINDOW(name))
	EQU(run_capacity, WINDOW(regs) + int(ValueSpan::sizeOffset()));
	EQU(run_base, WINDOW(regs) + int(ValueSpan::slotsOffset()));
	FIELD(kbase); FIELD(targetPc); FIELD(next); FIELD(remaining); FIELD(tmpkey);
	FIELD(cpu); FIELD(regs); FIELD(heap); FIELD(strings);
	FIELD(typeNames); FIELD(runStart); FIELD(runSource); FIELD(history); FIELD(threadRecord);
	FIELD(threadAddress); FIELD(rootThread);
	FIELD(guest); FIELD(ram); FIELD(ramEnd); FIELD(systemRomSize); FIELD(cartRomSize); FIELD(historyPages); FIELD(gcControl); FIELD(stackEnd);
	FIELD(globals); FIELD(systemGlobals);
	EQU(empty_string, EMPTY_STRING);
#undef FIELD
#undef WINDOW
#define BC(name) EQU(cost_##name, static_cast<u32>(BC_CYCLES[u8(Bc::name)]));
#include "spec/blua32/bytecode_list.inl"
#undef BC
#ifdef __ARM_FEATURE_IDIV
	asm volatile("|.define HAS_IDIV, 1");
#endif
#define BUILTIN(name, cycles) EQU(cost_ff_##name, BC_CYCLES[u8(Bc::CALL)] + cycles);
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
	static_assert(SYSTEM_ROM_BASE == 0 && SYSTEM_ROM_SIZE <= IO_BASE);
	EQU(ram_base, RAM_BASE);
	EQU(cart_base, CART_ROM_BASE);
	EQU(page_shift, HISTORY_PAGE_BYTE_SHIFT);
	// vm_arm.dasc PC2PROTO: every field is relative to bc[0].
#define PROTO(name, field) EQU(proto_##name, int(BLUA32_PROTO_##field##_OFFSET) - int(BLUA32_PROTO_SIZE))
	PROTO(k, K); PROTO(params, NUMPARAMS); PROTO(framesize, FRAMESIZE);
#undef PROTO
	EQU(closure_pc, CLOSURE_PC);
	static_assert(UPVALUE_ADDRESS_MASK == 0x3ffff8 && sizeof(TableNode) == 24);
	static_assert(ValueTag::Nil == ValueTag{} && VALUE_HEADER_BYTE_OFFSET == 4);
	EQU(tag_false, static_cast<int>(ValueTag::False));
	EQU(tag_true, static_cast<int>(ValueTag::True));
#if (__ARM_FP & 12) == 12
	asm volatile("|.define HAS_FPU, 1");
#ifdef __ARM_PCS_VFP
	asm volatile("|.define HFABI, 1");
#endif
	asm volatile("|.define number_pow, %c0" :: "X" (&luaPow));
	asm volatile("|.define number_sin, %c0" :: "X" (&luaSin));
	asm volatile("|.define number_cos, %c0" :: "X" (&luaCos));
	asm volatile("|.define number_tan, %c0" :: "X" (&luaTan));
	asm volatile("|.define number_asin, %c0" :: "X" (&luaAsin));
	asm volatile("|.define number_acos, %c0" :: "X" (&luaAcos));
	asm volatile("|.define number_atan, %c0" :: "X" (&luaAtan));
	asm volatile("|.define number_exp, %c0" :: "X" (&luaExp));
	asm volatile("|.define number_log, %c0" :: "X" (&luaLog));
	asm volatile("|.define number_atan2, %c0" :: "X" (&luaAtan2));
	asm volatile("|.define number_idiv, %c0" :: "X" (&luaFloatFloorDivideBits));
	asm volatile("|.define number_mod, %c0" :: "X" (&luaFloatModuloBits));
	EQU(float_nan, BLUA32_FLOAT_NAN);
#endif
	EQU(tag_float, static_cast<int>(ValueTag::Float));
	EQU(tag_table, static_cast<int>(ValueTag::Table));
	EQU(tag_string, static_cast<int>(ValueTag::String));
	EQU(string_data, BLUA32_STRING_RECORD_HEADER_SIZE);
	EQU(string_length, BLUA32_STRING_LENGTH_OFFSET);
	EQU(string_shift, BLUA32_STRING_RECORD_ALIGNMENT_SHIFT);
	EQU(gc_color, GC_COLOR_OFFSET);
	EQU(gc_black, GC_BLACK);
	EQU(gc_gray, GC_GRAY);
	EQU(gc_link, GC_RECORD_LINK);
	EQU(gc_changed, GC_CHANGED_HEAD);
	EQU(mark_again, static_cast<u32>(GcPhase::MarkAgain));
	EQU(tag_buffer, static_cast<int>(ValueTag::Buffer));
	static_assert(GC_RECORD_LINK + sizeof(u32) <= GC_RECORD_ALIGNMENT);
	EQU(tag_key, static_cast<int>(ValueTag::KeyIndex));
	EQU(tag_rom_table, static_cast<int>(ValueTag::RomTable));
	EQU(tag_builtin, static_cast<int>(ValueTag::BuiltinFunction));
	EQU(name_integer, machineString(MachineString::TypeInteger));
	EQU(name_float, machineString(MachineString::TypeFloat));
#define ARITH(name) EQU(arith_##name, static_cast<int>(OpCode::name))
	ARITH(ADD); ARITH(SUB); ARITH(MUL); ARITH(DIV); ARITH(MOD); ARITH(FLOORDIV); ARITH(POW);
	ARITH(BAND); ARITH(BOR); ARITH(BXOR); ARITH(SHL); ARITH(SHR); ARITH(UNM); ARITH(BNOT);
#undef ARITH
#define OPC(name, bc) EQU(op_##name, static_cast<int>(Bc::bc))
	OPC(call, CALL); OPC(callm, CALLM); OPC(callt, CALLT); OPC(callmt, CALLMT);
	OPC(itern, ITERN); OPC(iterl, ITERL); OPC(jmp, JMP); OPC(ret, RET);
	OPC(tgetv, TGETV); OPC(tgets, TGETS); OPC(tgetb, TGETB);
	OPC(tsetv, TSETV); OPC(tsets, TSETS); OPC(tsetb, TSETB);
	OPC(funcf, FUNCF); OPC(funcv, FUNCV);
#undef OPC
	EQU(meta_key, METATABLE_KEY);
	EQU(rawset_builtin, static_cast<int>(BuiltinFunctionId::RawSet));
	EQU(rawget_builtin, static_cast<int>(BuiltinFunctionId::RawGet));
	EQU(next_builtin, static_cast<int>(BuiltinFunctionId::Next));
	EQU(hash_rot, 32 - TABLE_HASH_ROTATE);
	EQU(hash_shift, TABLE_HASH_SHIFT);
	EQU(ref_rot1, 32 - TABLE_REF_ROT1);
	EQU(ref_rot12, 32 - TABLE_REF_ROT12);
	EQU(ref_rot3, 32 - TABLE_REF_ROT3);
#define HASH_WORD(name, value) EQU(name##_lo, (value) & 0xffffu); EQU(name##_hi, (value) >> 16)
	HASH_WORD(ref_bias, TABLE_REF_HASH_BIAS);
	HASH_WORD(hash_mul, TABLE_HASH_MULTIPLIER);
	HASH_WORD(hash_false, hashCanonicalTableKey(valueBool(false)));
	HASH_WORD(hash_true, hashCanonicalTableKey(valueBool(true)));
	HASH_WORD(hash_builtin, hashCanonicalTableKey(valueFromTag(ValueTag::BuiltinFunction)));
#undef HASH_WORD
	EQU(rom_array, BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET);
	EQU(rom_hash, BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET);
	EQU(rom_border, BLUA32_TABLE_TEMPLATE_BORDER_OFFSET);
	EQU(rom_header, BLUA32_TABLE_TEMPLATE_HEADER_SIZE);
	EQU(tab_hash, static_cast<int>(TableHeader::Hash));
	EQU(tab_nodes, static_cast<int>(TableHeader::HashStorage));
	EQU(tab_array, static_cast<int>(TableHeader::Array));
	EQU(tab_values, static_cast<int>(TableHeader::ArrayStorage));
	EQU(tab_nomm, TABLE_NOMM_OFFSET);
	EQU(mm_index, MM_INDEX);
	EQU(mm_newindex, MM_NEW_INDEX);
	EQU(mm_equal, MM_EQUAL);
	EQU(mm_length, MM_LENGTH);
	EQU(tab_meta, static_cast<int>(TableHeader::Metatable));
	EQU(node_key, offsetof(TableNode, key));
	EQU(node_next, offsetof(TableNode, next));
	EQU(closure_words, CLOSURE_CAPTURE_WORDS);
	EQU(cell_ref, UPVALUE_REF);
	EQU(cell_flags, UPVALUE_FLAGS);
	EQU(cell_open, UPVALUE_OPEN);
	EQU(thread_protected, static_cast<u32>(ThreadField::ProtectedDepth));
	EQU(depth_msb, std::bit_width(THREAD_CONTROL_COUNT_MASK) - 1);
	EQU(thread_status, static_cast<u32>(ThreadField::Status));
	EQU(thread_resumer, static_cast<u32>(ThreadField::Resumer));
	EQU(thread_result, static_cast<u32>(ThreadField::CallBase));
	static_assert(u32(ThreadField::ReturnCount) == u32(ThreadField::CallBase) + 4);
	EQU(co_wrap, CallResultPlacement::wrapBit);
	EQU(co_dead, static_cast<u32>(ThreadStatus::Dead));
	EQU(co_running, static_cast<u32>(ThreadStatus::Running));
	EQU(co_normal, static_cast<u32>(ThreadStatus::Normal));
	EQU(co_suspended, static_cast<u32>(ThreadStatus::Suspended));
	EQU(thread_open, static_cast<u32>(ThreadField::OpenHead));
	EQU(thread_multres, static_cast<u32>(ThreadField::Multres));
	EQU(tag_thread, static_cast<int>(ValueTag::Thread));
	EQU(tag_int, static_cast<int>(ValueTag::Integer));
	EQU(tag_rom, static_cast<int>(ValueTag::RomFunction));
	EQU(tag_closure, static_cast<int>(ValueTag::Closure));
	EQU(frame_detached, FRAME_TYPE_DETACHED);
	EQU(frame_control_bytes, FRAME_DETACHED_SLOTS * sizeof(Value));
	EQU(frame_cont, FRAME_TYPE_DETACHED | (FRAME_IMPLICIT_RESULT << FRAME_LINK_SLOT_SHIFT));
	EQU(frame_mark, FRAME_MARK);
	EQU(frame_delta, FRAME_DELTA);
	EQU(frame_control_slots, FRAME_DETACHED_SLOTS);
	EQU(cont_multres, FrameControlSlot::EntryMultres * sizeof(Value));
	static_assert(FrameControlSlot::Continuation == 1);
	EQU(cont_ra, FrameCont::Ra);
	EQU(cont_condt, FrameCont::CondT);
	EQU(cont_condf, FrameCont::CondF);
	static_assert(FrameCont::Nop < FrameCont::Ra && FrameCont::Cat > FrameCont::CondF && FrameCont::OperandShift == 8);
	EQU(frame_varg, FRAME_TYPE_VARG);
	EQU(frame_protected, FRAME_TYPE_PROTECTED);
	EQU(varg_count, VARG_COUNT);
	EQU(frame_type, FRAME_TYPE_MASK);
#undef EQU
	asm volatile("|.define switch_thread, %c0" :: "X" (&ScalarWindow::switchThread));
	asm volatile("|.define gc_barrieruv, %c0" :: "X" (&GcHeap::writeBlackClosedValue));
	asm volatile("|.define gc_root, %c0" :: "X" (&GcHeap::writeRoot));
	asm volatile("|.define func_closeuv, %c0" :: "X" (&Thread::closeOpenPrefix));
	asm volatile("|.define meta_call, %c0" :: "X" (&ScalarWindow::metaCall));
	asm volatile("|.define call_builtin, %c0" :: "X" (&CPU::executeBuiltin));
	asm volatile("|.define func_newL_gc, %c0" :: "X" (&CPU::newLuaFunction));
	asm volatile("|.define meta_arith, %c0" :: "X" (&CPU::executeArithmetic));
	asm volatile("|.define meta_len, %c0" :: "X" (&CPU::executeLength));
	asm volatile("|.define meta_for, %c0" :: "X" (&prepareNumericFor));
	asm volatile("|.define meta_comp, %c0" :: "X" (&CPU::executeDeferredComparison));
	asm volatile("|.define meta_cat, %c0" :: "X" (&CPU::executeConcat));
	asm volatile("|.define lib_checknum, %c0" :: "X" (&checkMathNumber));
	static_assert(sizeof(StringRange::Arguments) == 12);
	asm volatile("|.define lib_string_sub, %c0" :: "X" (&StringRange::checkSub));
	asm volatile("|.define buf_putstr_Reverse, %c0" :: "X" (&CPU::putString<BuiltinFunctionId::StringReverse>));
	asm volatile("|.define buf_putstr_Lower, %c0" :: "X" (&CPU::putString<BuiltinFunctionId::StringLower>));
	asm volatile("|.define buf_putstr_Upper, %c0" :: "X" (&CPU::putString<BuiltinFunctionId::StringUpper>));
	asm volatile("|.define strfmt_number, %c0" :: "X" (&internNumber));
	asm volatile("|.define str_new, %c0" :: "X" (&StringPool::internBytes));
	asm volatile("|.define tab_reasize, %c0" :: "X" (&TableRecord::writableArray));
	asm volatile("|.define tab_new, %c0" :: "X" (&TableRecord::create));
	asm volatile("|.define tab_dup, %c0" :: "X" (&ScalarWindow::duplicateTable));
	asm volatile("|.define tab_len, %c0" :: "X" (&TableRecord::length));
	asm volatile("|.define meta_tget, %c0" :: "X" (&ScalarWindow::metaGet));
	asm volatile("|.define meta_tset, %c0" :: "X" (&CPU::storeTableIndex));
	asm volatile("|.define new_key, %c0" :: "X" (&TableRecord::newKey));
}

} // namespace bmsx
