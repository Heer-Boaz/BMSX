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
	static_assert(sizeof(PreparedCode::Function) == BLUA32_LFUNC_SIZE);
	static_assert(RAM_RECORD_WORD_MASK == 0x3ffffc);
	static_assert(sizeof(std::unique_ptr<ClosurePage>) == 4 && offsetof(ClosurePage, pcs) == 0);
	static_assert(MAPPED_PAGE_BYTE_SHIFT == 10 && GC_RECORD_SHIFT == 3 && MAIN_RAM_SIZE == (1u << 22));
	static_assert(FRAME_LINK_SLOT_SHIFT == 2 && FRAME_LINK_INDEX_SHIFT == 10);
	static_assert(INSTRUCTION_JUMP_BIAS == 0x8000 && INSTRUCTION_BYTES == 4);

	static_assert(BC_CYCLES[u8(Bc::CLOSURE)] == BC_CYCLES[u8(Bc::CLOSUREREG)]);
	// Dynamic and sparse keys join the corresponding hash handlers.
	static_assert(BC_CYCLES[u8(Bc::UNM)] == BC_CYCLES[u8(Bc::BNOT)]);
	static_assert(BC_CYCLES[u8(Bc::GETI)] == BC_CYCLES[u8(Bc::GETT)]);
	static_assert(BC_CYCLES[u8(Bc::GETT)] == BC_CYCLES[u8(Bc::GETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::GETT)] == BC_CYCLES[u8(Bc::SELF)]);
	static_assert(BC_CYCLES[u8(Bc::SETI)] == BC_CYCLES[u8(Bc::SETT)]);
	static_assert(BC_CYCLES[u8(Bc::SETIK)] == BC_CYCLES[u8(Bc::SETTK)]);
	static_assert(BC_CYCLES[u8(Bc::SETT)] == BC_CYCLES[u8(Bc::SETFIELD)]);
	static_assert(BC_CYCLES[u8(Bc::SETTK)] == BC_CYCLES[u8(Bc::SETFIELDK)]);
	static_assert(BC_CYCLES[u8(Bc::SETTK)] == BC_CYCLES[u8(Bc::SETT)]);

	// Bind assembly constants to the compiler's target layout and tariffs.
#define EQU(name, value) asm volatile("#define " #name " %c0" :: "i" (value))
	static_assert(offsetof(ArmState, window) == 0);
	constexpr int dispatch = offsetof(ArmState, dispatch);
	EQU(dispatch_offset, dispatch);
#define WINDOW(name) (static_cast<int>(offsetof(ScalarWindow, name)) - dispatch)
#define FIELD(name) EQU(run_##name, WINDOW(name))
	EQU(run_capacity, WINDOW(regs) + int(ValueSpan::sizeOffset()));
	EQU(run_base, WINDOW(regs) + int(ValueSpan::slotsOffset()));
	FIELD(entryPc); FIELD(targetPc); FIELD(next); FIELD(remaining); FIELD(tmpkey);
	FIELD(observedWord); FIELD(exitRequested);
	FIELD(cpu); FIELD(regs); FIELD(heap); FIELD(strings);
	FIELD(typeNames); FIELD(runStart); FIELD(runSource); FIELD(sourcePc); FIELD(history); FIELD(threadRecord);
	FIELD(thread); FIELD(threadAddress); FIELD(rootThread);
	FIELD(ramEnd); FIELD(watches); FIELD(bios); FIELD(cart);
	FIELD(globals); FIELD(systemGlobals);
	static_assert(SYSTEM_EXECUTION_DOMAIN_ID == -1 && CART_EXECUTION_DOMAIN_ID == 0);
	EQU(run_systemBank, WINDOW(banks[0]));
	EQU(run_cartBank, WINDOW(banks[1]));
	static_assert(offsetof(RomBank, framePcBias) == offsetof(RomBank, functionBias) + 4);
	EQU(run_systemFunctions, WINDOW(banks[0].functionBias));
	EQU(run_cartFunctions, WINDOW(banks[1].functionBias));
	EQU(bank_pool, offsetof(RomBank, pool));
	EQU(bank_poolSize, offsetof(RomBank, poolSize));
	EQU(empty_string, EMPTY_STRING);
	EQU(bank_templates, offsetof(RomBank, templates));
	EQU(template_bytes, sizeof(TableTemplate));
	FIELD(ram); FIELD(ramTextBias); FIELD(closurePages); FIELD(gcControl); FIELD(stackEnd);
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
	EQU(bios_size, SYSTEM_ROM_SIZE);
	EQU(ram_base, RAM_BASE);
	EQU(cart_base, CART_ROM_BASE);
	EQU(page_shift, MAPPED_PAGE_BYTE_SHIFT);
	EQU(span_data, offsetof(Span<const u8>, data_));
	EQU(span_length, offsetof(Span<const u8>, size_));
	// vm_arm.dasc PC2PROTO: every field is relative to bc[0].
	constexpr int header = offsetof(PreparedCode, header);
	EQU(code_words, INSTRUCTION_BYTES);
	EQU(code_header, header);
	EQU(code_bias, int(offsetof(PreparedCode, framePcBias)) - header);
	EQU(code_k, int(offsetof(PreparedCode, constants)) - header);
	EQU(code_capacity, 1);
	EQU(code_pc, int(offsetof(PreparedCode, entry) + offsetof(FunctionEntry, codeAddress)) - header);
	EQU(code_params, int(offsetof(PreparedCode, entry) + offsetof(FunctionEntry, numParams)) - header);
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
	static_assert(BC_CYCLES[u8(Bc::SETI)] == BC_CYCLES[u8(Bc::SETT)]);
	static_assert(BC_CYCLES[u8(Bc::SETIK)] == BC_CYCLES[u8(Bc::SETT)]);
	EQU(watch_groups, MAPPED_WATCH_GROUP_MASK);
	EQU(tag_key, static_cast<int>(ValueTag::KeyIndex));
	EQU(tag_rom_table, static_cast<int>(ValueTag::RomTable));
	EQU(tag_builtin, static_cast<int>(ValueTag::BuiltinFunction));
	EQU(name_integer, machineString(MachineString::TypeInteger));
	EQU(name_float, machineString(MachineString::TypeFloat));
	EQU(op_concatn, static_cast<int>(Bc::CONCATN));
	EQU(op_call, static_cast<int>(Bc::CALL));
	static_assert(BC_CYCLES[u8(Bc::CALL)] == BC_CYCLES[u8(Bc::CALLT)]);
	EQU(op_callt, static_cast<int>(Bc::CALLT));
	EQU(meta_key, METATABLE_KEY);
	EQU(rawset_builtin, static_cast<int>(BuiltinFunctionId::RawSet));
	EQU(rawget_builtin, static_cast<int>(BuiltinFunctionId::RawGet));
	EQU(next_builtin, static_cast<int>(BuiltinFunctionId::Next));
	EQU(get_index, u8(Bc::GETT));
	EQU(get_immediate, u8(Bc::GETI));
	EQU(get_self, u8(Bc::SELF));
	EQU(set_index, u8(Bc::SETT));
	EQU(set_immediate, u8(Bc::SETI));
	EQU(set_field_k, u8(Bc::SETFIELDK));
	EQU(set_index_k, u8(Bc::SETTK));
	EQU(set_immediate_k, u8(Bc::SETIK));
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
	EQU(closure_count, CLOSURE_COUNT_BEFORE);
	EQU(closure_words, CLOSURE_CAPTURE_WORDS);
	EQU(cell_ref, UPVALUE_REF);
	EQU(cell_flags, UPVALUE_FLAGS);
	EQU(cell_open, UPVALUE_OPEN);
	EQU(thread_protected, static_cast<u32>(ThreadField::ProtectedDepth));
	EQU(depth_msb, std::bit_width(THREAD_CONTROL_COUNT_MASK) - 1);
	EQU(thread_stack, static_cast<u32>(ThreadField::StackBlock));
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
	EQU(receiver_base, FrameControlSlot::ReceiverBase * sizeof(Value));
	EQU(receiver_word, FrameControlSlot::ReceiverWord * sizeof(Value));
	EQU(entry_multres, FrameControlSlot::EntryMultres * sizeof(Value));
	EQU(predicate_base, CallResultPlacement::predicateBase);
	EQU(concat_base, CallResultPlacement::concatBase);
	EQU(caller_base, FrameControlSlot::CallerBase * sizeof(Value));
	EQU(frame_varg, FRAME_TYPE_VARG);
	EQU(frame_protected, FRAME_TYPE_PROTECTED);
	EQU(vararg_count, VARARG_COUNT);
	EQU(frame_type, FRAME_TYPE_MASK);
	EQU(op_ret, static_cast<int>(Bc::RET));
	EQU(op_jmp, static_cast<int>(Bc::JMP));
	EQU(iter_call, static_cast<int>(Bc::ITERN));
	EQU(op_iterl, static_cast<int>(Bc::ITERL));
	EQU(observe, int(dispatchByte(DispatchOp::Observe)));
	EQU(refresh, dispatchByte(DispatchOp::Refresh));
#undef EQU
	asm volatile("|.define dispatch_ins, %c0" :: "X" (&ScalarWindow::dispatchIns));
	asm volatile("|.define protected_entry, %c0" :: "X" (&ScalarWindow::protectedEntry));
	asm volatile("|.define bind_closure, %c0" :: "X" (&CPU::bindClosure));
	asm volatile("|.define switch_thread, %c0" :: "X" (&ScalarWindow::switchThread));
	asm volatile("|.define state_growstack, %c0" :: "X" (&ScalarWindow::growStack));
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
	asm volatile("|.define tab_dup, %c0" :: "X" (&TableRecord::duplicate));
	asm volatile("|.define tab_len, %c0" :: "X" (&TableRecord::length));
	asm volatile("|.define meta_tget, %c0" :: "X" (&ScalarWindow::metaGet));
	asm volatile("|.define meta_tset, %c0" :: "X" (&CPU::storeTableIndex));
	asm volatile("|.define new_key, %c0" :: "X" (&TableRecord::newKey));
}

} // namespace bmsx
