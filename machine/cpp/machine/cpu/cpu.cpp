#include "machine/cpu/cpu.h"
#include "machine/cpu/frame_placement.h"

#include <bit>
#include "machine/cpu/upvalue.h"
#include "machine/cpu/value_arithmetic.h"
#include "machine/cpu/lua_random.h"
#include "machine/cpu/numeric_for.h"
#include "machine/cpu/string_library.h"
#include "machine/cpu/value_comparison.h"
#include "common/number_format.h"
#if defined(BMSX_NATIVE_COMPILER_WORKER)
#include "machine/cpu/jit/worker.h"
#endif

#include "common/compiler.h"
#include "common/scope_exit.h"
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include "machine/cpu/jit/source_policy.h"
#include "machine/cpu/jit/runtime/execution.h"
#endif
#include "common/endian.h"
#include "machine/common/numeric.h"
#include "spec/blua32/numeric.h"
#include "spec/blua32/pow.h"
#include "machine/devices/irq/controller.h"
#include "spec/blua32/builtin.h"
#include "spec/blua32/image_format.h"
#include "machine/memory/memory.h"
#include <algorithm>
#include <cctype>
#include <charconv>
#include <stdexcept>
#include <unordered_set>

namespace bmsx {

// start repeated-sequence-acceptable -- CPU interpreter hot paths keep duplicated opcode/register statements inline.

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
namespace {
// Both the frames and the thread's open list are visited from high to low.
// A fixed callee may borrow a slot still captured in its caller. Do not
// assign that cell exclusively to the first frame that sees it.
struct OpenCaptureWindows {
	u32 next, stackOffset, lowest = UINT32_MAX, highestTop = 0;

	u32 prefix(const Memory& memory, u32 base, u32 end) {
		u32 top = lowest < end ? std::min(end, highestTop) : base;
		while (next) {
			const u32 slot = (memory.readRamRecordWord(next + UPVALUE_REF) - stackOffset) / sizeof(Value);
			if (slot < base) break;
			highestTop = std::max(highestTop, slot + 1);
			if (slot < end && top == base) top = slot + 1;
			lowest = slot;
			next = memory.readRamRecordWord(next + UPVALUE_NEXT);
		}
		return top - base;
	}
};
} // namespace
#endif

BuiltinResultsScratchScope::BuiltinResultsScratchScope(CPU& cpu, BuiltinResults& out) noexcept
	: m_cpu(&cpu)
	, m_out(&out) {
}

BuiltinResultsScratchScope::BuiltinResultsScratchScope(BuiltinResultsScratchScope&& other) noexcept
	: m_cpu(other.m_cpu)
	, m_out(other.m_out) {
	other.m_cpu = nullptr;
	other.m_out = nullptr;
}

BuiltinResultsScratchScope::~BuiltinResultsScratchScope() {
	if (m_cpu) {
		m_out->clear();
		m_cpu->m_builtinResultScratchIndex -= 1;
	}
}

CPU::LocalRootsScope::LocalRootsScope(CPU& cpu)
	: m_cpu(&cpu)
	, m_base(cpu.m_localRoots.size()) {
	cpu.m_stringPool.beginLocalRoots();
	cpu.m_localRootScopeDepth += 1;
}

CPU::LocalRootsScope::LocalRootsScope(LocalRootsScope&& other) noexcept
	: m_cpu(other.m_cpu)
	, m_base(other.m_base) {
	other.m_cpu = nullptr;
	other.m_base = 0;
}

CPU::LocalRootsScope::~LocalRootsScope() {
	if (m_cpu) {
		m_cpu->releaseLocalRoots(m_base);
	}
}

CPU::CPU(
	Memory& memory,
	IrqController& irqController,
	ExecutionAddressSpace& executionAddressSpace
)
	: m_memory(memory)
	, m_irqController(irqController)
	, m_executionAddressSpace(executionAddressSpace)
	, m_heapAllocator(memory)
	, m_luaHeap(*this)
	, m_stringPool(m_luaHeap, memory, m_heapAllocator)
	, m_heap(*this, m_luaHeap, m_memory, m_heapAllocator, m_stringPool)
	, m_patternMatcher(m_stringPool)
	, m_stringFormatter(m_heap, m_stringPool, m_concatBuffer)
	, m_rootView(m_heap)
	, m_transferViews{Thread{m_heap}, Thread{m_heap}}
	, m_errorInErrorHandlingValue(valueString(m_stringPool.intern("error in error handling")))
	, m_systemGlobalBank(memory, m_heap)
	, m_globalBank(memory, m_heap) {
	m_cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;
	m_luaFaultErrorValues.fill(valueNil());
	m_luaFaultErrorValues[LUA_FAULT_REASON_UNKNOWN] = valueString(m_stringPool.intern("Attempted to get length of an unsupported value."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_CALL_NON_FUNCTION] = valueString(m_stringPool.intern("Attempted to call a non-function value."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_INDEX_NON_TABLE] = valueString(m_stringPool.intern("Attempted to index field on a non-table value."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_ASSIGN_NON_TABLE] = valueString(m_stringPool.intern("Attempted to assign to a non-table value."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_INDEX_NIL] = valueString(m_stringPool.intern("Table index is nil."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_METATABLE_LOOP] = valueString(m_stringPool.intern("Metatable index chain too long."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_ITERATE_NON_TABLE] = valueString(m_stringPool.intern("Attempted to iterate a non-table value."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION] = valueString(m_stringPool.intern("xpcall error handler must be a function."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_EXPLICIT_ERROR] = valueString(m_stringPool.intern("<no error object>"));
	m_luaFaultErrorValues[LUA_FAULT_REASON_OUT_OF_MEMORY] = valueString(m_stringPool.intern("Out of memory."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_INVALID_ARGUMENT] = valueString(m_stringPool.intern("Invalid argument."));
	m_luaFaultErrorValues[LUA_FAULT_REASON_INVALID_NEXT_KEY] = valueString(m_stringPool.intern("invalid key to 'next'"));
	m_luaFaultErrorValues[LUA_FAULT_REASON_INDEX_NAN] = valueString(m_stringPool.intern("Table index is NaN."));
	m_builtinResultScratch.reserve(1);
	m_builtinResultScratch.get(0).ensureCapacity(8);
	m_builtinResultScratch.clear();
	m_rootView.select(createThread(0u));
	m_rootView.bindStack();
	m_rootView.setStatus(ThreadStatus::Running);
	m_activeThread = &m_rootView;
	m_completionThreadAddress = m_rootView.address;
	m_memory.attachMappedPageInvalidator(*this);
}

CPU::~CPU() {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	m_nativeCompilerWorker.reset();
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	clearNativeContinuationBindings();
#endif
	m_memory.detachMappedPageInvalidator();
}

Value CPU::createBuiltinFunction(BuiltinFunctionId id) {
	return valueBuiltinFunction(id);
}

TableRecord CPU::createTable(int arraySize, int hashSize) {
	return TableRecord(m_heap, allocateTable(arraySize, hashSize, LuaAllocationMode::Direct));
}

u32 CPU::allocateClosure(const FunctionPrototype& prototype, u32 count, bool canonical) {
	const bool latched = !m_functionRecordLatch.romBacked;
	const u32 address = m_luaHeap.allocateRecord(closureRecordBytes(count, latched), true, 0, 0);
	ClosureRecord::initialize(m_memory, address, prototype, m_heap.white(), count, canonical, latched);
	m_heap.publishObject(address);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!latched) {
		if (const auto* v = m_functionRecordLatch.image->romFunctions.find(prototype.functionAddress)) v->countNativeClosure();
	}
#endif
	return address;
}

void CPU::reset() {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	const Blua32ExecutionBoot systemBoot =
		m_executionAddressSpace.resolveSystemDomain();
	const u32 systemResetFunctionAddress = systemBoot.startupFunctionAddress;
	const u32 systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	clearCallStack();
	for (auto& view : m_transferViews) view.select(0u);
	m_heap.stringIndexTable = valueNil();
	m_interruptEventPending = false;
	m_runSignals = 0u;
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_pendingAllocation = {};
	m_programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	m_cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
	m_cop0Words[COP0_CAUSE] = 0u;
	m_cop0Words[COP0_EPC] = 0u;
	m_cop0Words[COP0_BAD_ADDRESS] = 0u;
	m_cop0Words[COP0_LUA_FAULT_REASON] = 0u;
	m_exceptionDomainWord = 0u;
	m_nmiReturnCauseWord = 0u;
	m_nmiReturnEpcWord = 0u;
	m_nmiReturnBadAddressWord = 0u;
	m_nmiReturnLuaFaultReasonWord = 0u;
	m_nmiReturnExceptionDomainWord = 0u;
	m_staticClosuresByAddress.clear();
	m_memory.clearMappedPageWriteWatches();
	if (!setProgramHeapFloor(systemBoot.staticEnd)) { hardHalt(); return; }
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	clearNativeContinuationBindings();
#endif
	for (auto& image : m_executionImagesByDomain) {
		if (image) releaseImageData(*image);
		image.reset();
	}
	m_unpublishedRomMask = 0u;
	m_stringPool.clearRomTables();
	std::unique_ptr<Blua32ExecutionImage> activatedSystemImage =
		activateExecutionImage(systemBoot);
	m_systemImage = activatedSystemImage.get();
	m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)] =
		std::move(activatedSystemImage);
	m_systemExceptionFunctionAddress = systemExceptionFunctionAddress;
	latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, m_systemImage);
	if (!readFunctionRecord(*m_systemImage, systemResetFunctionAddress, executionBusSignalsForDomain(SYSTEM_EXECUTION_DOMAIN_ID))) {
		hardHalt();
		return;
	}
	u32 systemResetClosure = staticClosureForRecord(decodePrototype(m_functionRecordLatch));
	pushFrame(systemResetClosure, {}, {});
	collectHeap();
}

void CPU::installBootPrimitives() {
	for (const LuaBootPrimitive& primitive : LUA_BOOT_PRIMITIVES) {
		setSystemGlobalByKey(
			m_stringPool.intern(primitive.name),
			createBuiltinFunction(primitive.id)
		);
	}
}

void CPU::decodeConstantPool(ExecutionDomainId executionDomainId, u32 tableAddress, ValueSpan constPool) {
	const u32 constantCount = static_cast<u32>(constPool.size());
	if (constantCount == 0u) return;
	m_executionAddressSpace.bindReadOnlyView(
		executionDomainId,
		tableAddress,
		static_cast<size_t>(constantCount) * BLUA32_CONSTANT_RECORD_SIZE,
		m_executionTableView
	);
	for (u32 index = 0; index < constantCount; ++index) {
		const u8* record = m_executionTableView.data()
			+ static_cast<size_t>(index) * BLUA32_CONSTANT_RECORD_SIZE;
		switch (static_cast<Blua32ConstantTag>(
			readLE32(record + BLUA32_CONSTANT_TAG_OFFSET)
		)) {
			case Blua32ConstantTag::Nil:
				constPool.setPrimitive(index, ValueTag::Nil);
				break;
			case Blua32ConstantTag::False:
				constPool.setPrimitive(index, ValueTag::False);
				break;
			case Blua32ConstantTag::True:
				constPool.setPrimitive(index, ValueTag::True);
				break;
			case Blua32ConstantTag::Integer:
				constPool.set(index, valueInteger(static_cast<i32>(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET))));
				break;
			case Blua32ConstantTag::Float:
				constPool.set(index, valueFloatBits(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)));
				break;
			case Blua32ConstantTag::String:
				constPool.set(index, valueString(m_stringPool.resolveImageRecord(
					executionDomainId,
					readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)
				)));
				break;
			default:
				throw BMSX_RUNTIME_ERROR("BLua32 constant tag is invalid.");
		}
	}
}

// lj_bcread.c bcread_ktab: each template is built with the string identities
// of this activation; its parts are presized for every keyed field. A restore
// finds the identities its saved RAM holds instead of retaining them again.
void CPU::installTableTemplates(Blua32ExecutionImage& image, u32 address, u32 count, bool restoring) {
	const ExecutionDomainId domain = image.executionDomainId;
	auto& arrays = image.tableTemplateArrays;
	auto& nodes = image.tableTemplateNodes;
	image.tableTemplates.resize(count);
	std::vector<std::array<size_t, 2>> parts(count);
	const auto entryValue = [&](const u8* entry) {
		const u32 payload = readLE32(entry + BLUA32_TABLE_TEMPLATE_VALUE_PAYLOAD_OFFSET);
		switch (static_cast<Blua32ConstantTag>(readLE32(entry + BLUA32_TABLE_TEMPLATE_VALUE_TAG_OFFSET))) {
			case Blua32ConstantTag::Nil: return valueNil();
			case Blua32ConstantTag::False: return valueBool(false);
			case Blua32ConstantTag::True: return valueBool(true);
			case Blua32ConstantTag::Integer: return valueInteger(static_cast<i32>(payload));
			case Blua32ConstantTag::Float: return valueFloatBits(payload);
			case Blua32ConstantTag::String: {
				const StringId id = restoring ? m_stringPool.findImageRecord(domain, payload) : m_stringPool.resolveImageRecord(domain, payload);
				if (isRamStringId(id)) image.constantStringRoots.push_back(id);
				return valueString(id);
			}
		}
		throw BMSX_RUNTIME_ERROR("BLua32 table template value tag is invalid.");
	};
	for (u32 index = 0; index < count; ++index) {
		m_executionAddressSpace.bindReadOnlyView(domain, address, BLUA32_TABLE_TEMPLATE_HEADER_SIZE, m_executionTableView);
		const u8* record = m_executionTableView.data();
		const u32 arraySize = readLE32(record + BLUA32_TABLE_TEMPLATE_ARRAY_COUNT_OFFSET);
		const u32 entryCount = readLE32(record + BLUA32_TABLE_TEMPLATE_ENTRY_COUNT_OFFSET);
		const u32 keyedFields = readLE32(record + BLUA32_TABLE_TEMPLATE_KEYED_FIELD_COUNT_OFFSET);
		if (arraySize > MAIN_RAM_SIZE / sizeof(Value) || keyedFields > MAIN_RAM_SIZE / HASH_NODE_BYTES || entryCount > keyedFields) {
			throw BMSX_RUNTIME_ERROR("BLua32 table template exceeds main RAM.");
		}
		const u32 bytes = static_cast<u32>(blua32TableTemplateBytes(arraySize, entryCount));
		m_executionAddressSpace.bindReadOnlyView(domain, address, bytes, m_executionTableView);
		const u8* entry = m_executionTableView.data() + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		const u32 hashSize = static_cast<u32>(TableRecord::hashCapacity(static_cast<int>(keyedFields)));
		parts[index] = {arrays.size(), nodes.size()};
		arrays.resize(arrays.size() + arraySize);
		nodes.resize(nodes.size() + hashSize);
		const std::span<Value> array(arrays.data() + parts[index][0], arraySize);
		const std::span<TableNode> hash(nodes.data() + parts[index][1], hashSize);
		for (TableNode& node : hash) node.next = TABLE_NODE_CHAIN_END;
		for (Value& slot : array) {
			slot = entryValue(entry);
			entry += BLUA32_TABLE_TEMPLATE_VALUE_SIZE;
		}
		i32 free = static_cast<i32>(hashSize) - 1;
		for (u32 pair = 0; pair < entryCount; ++pair, entry += 2u * BLUA32_TABLE_TEMPLATE_VALUE_SIZE) {
			const Value key = canonicalTableKey(entryValue(entry));
			if (isNil(key) || valueIsNaN(key)) throw BMSX_RUNTIME_ERROR("BLua32 table template key is invalid.");
			TableRecord::setTemplateEntry(array, hash, free, key, entryValue(entry + BLUA32_TABLE_TEMPLATE_VALUE_SIZE));
		}
		image.tableTemplates[index] = {nullptr, nullptr, arraySize, hashSize, free, TableRecord::finishTemplate(hash, m_heap.newIndexKey)};
		address += bytes;
	}
	for (u32 index = 0; index < count; ++index) {
		image.tableTemplates[index].array = arrays.data() + parts[index][0];
		image.tableTemplates[index].nodes = nodes.data() + parts[index][1];
	}
}

void CPU::releaseImageData(Blua32ExecutionImage& image) {
	if (const u32 base = std::exchange(image.globalMapBase, 0u)) {
		m_luaHeap.releaseRecord(base, image.globalMapBytes());
	}
	if (const u32 base = std::exchange(image.constantBase, 0u)) {
		m_luaHeap.releaseRecord(base, static_cast<u32>(image.constPool.size()) * (sizeof(u32) + sizeof(u8)));
	}
}

void CPU::registerGlobalNames(ExecutionDomainId domain, u32 tableAddress, u32 nameCount, GlobalBank& bank, u32 destination) {
	if (nameCount == 0u) return;
	m_executionAddressSpace.bindReadOnlyView(domain, tableAddress,
		static_cast<size_t>(nameCount) * BLUA32_GLOBAL_NAME_RECORD_SIZE, m_executionTableView);
	for (u32 index = 0; index < nameCount; ++index) {
		const u8* record = m_executionTableView.data() + static_cast<size_t>(index) * BLUA32_GLOBAL_NAME_RECORD_SIZE;
		const StringId key = m_stringPool.resolveImageRecord(domain, readLE32(record + BLUA32_GLOBAL_NAME_ADDRESS_OFFSET));
		m_memory.writeRamRecordWord(destination + index * 4u, bank.registerName(key));
	}
}

std::unique_ptr<Blua32ExecutionImage> CPU::activateExecutionImage(
	Blua32ExecutionBoot executionBoot, std::optional<std::array<u32, 2>> restoredBases, ExecutionImageUpdate update
) {
	const bool restoring = restoredBases.has_value();
	const ExecutionDomainId executionDomainId = executionBoot.executionDomainId;
	auto image = std::make_unique<Blua32ExecutionImage>();
	image->executionDomainId = executionDomainId;
	image->irqFunctionAddress = executionBoot.irqFunctionAddress;
	image->staticEnd = executionBoot.staticEnd;
	m_executionAddressSpace.bindReadOnlyView(
		executionDomainId,
		executionBoot.imageAddress,
		BLUA32_IMAGE_HEADER_SIZE,
		m_executionReadView
	);
	const u8* header = m_executionReadView.data();
	if (readLE32(header + BLUA32_IMAGE_MAGIC_OFFSET) != BLUA32_IMAGE_MAGIC) {
		throw BMSX_RUNTIME_ERROR("BLua32 image magic is invalid.");
	}
	const u32 constantTableAddress = readLE32(
		header + BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET
	);
	const u32 constantCount = readLE32(
		header + BLUA32_IMAGE_CONSTANT_COUNT_OFFSET
	);
	const u32 globalNameTableAddress = readLE32(
		header + BLUA32_IMAGE_GLOBAL_NAME_TABLE_ADDRESS_OFFSET
	);
	const u32 globalNameCount = readLE32(
		header + BLUA32_IMAGE_GLOBAL_NAME_COUNT_OFFSET
	);
	const u32 systemGlobalNameTableAddress = readLE32(
		header + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_TABLE_ADDRESS_OFFSET
	);
	const u32 systemGlobalNameCount = readLE32(
		header + BLUA32_IMAGE_SYSTEM_GLOBAL_NAME_COUNT_OFFSET
	);
	const u32 templateAddress = readLE32(header + BLUA32_IMAGE_TABLE_TEMPLATE_ADDRESS_OFFSET);
	const u32 templateCount = readLE32(header + BLUA32_IMAGE_TABLE_TEMPLATE_COUNT_OFFSET);
	constexpr u32 constantSlotBytes = sizeof(Value);
	if (constantCount > MAIN_RAM_SIZE / constantSlotBytes
		|| static_cast<u64>(globalNameCount) + systemGlobalNameCount > MAIN_RAM_SIZE / sizeof(u32)) {
		throw BMSX_RUNTIME_ERROR("BLua32 image bank extents exceed main RAM.");
	}
	image->romFunctions = Blua32RomFunctionDirectory::read(m_memory, executionDomainId, header, constantCount);
	if (update == ExecutionImageUpdate::Replace) {
		std::vector<u32> retainedCaptures;
		admitImageReplacement(*image, retainedCaptures);
		if (executionDomainId == m_programExecutionDomainId && !m_heapAllocator.setFloor(executionBoot.staticEnd)) {
			throw BMSX_RUNTIME_ERROR("Replacement program static storage overlaps live language-heap pages.");
		}
		// The new source did not create these cells. A former reader may now
		// be paired with an ordinary Lua writer of the same captured local.
		for (u32 cell : retainedCaptures) Upvalue::forgetImmutable(m_memory, cell);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		discardNativeCompilation();
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		clearNativeContinuationBindings();
#endif
	}
	if (!restoring) m_stringPool.activateRomTable(executionDomainId,
		readLE32(header + BLUA32_IMAGE_STRING_BUCKET_ADDRESS_OFFSET),
		readLE32(header + BLUA32_IMAGE_STRING_BUCKET_COUNT_OFFSET));
	image->globalNameCount = globalNameCount;
	image->systemNameCount = systemGlobalNameCount;
	if (const u32 bytes = image->globalMapBytes()) {
		image->globalMapBase = restoring ? (*restoredBases)[1] : m_luaHeap.allocateRecord(bytes, false, 0, 0);
		const u32 base = image->globalMapBase;
		if (!restoring) {
			registerGlobalNames(executionDomainId, globalNameTableAddress, globalNameCount, m_globalBank, base);
			registerGlobalNames(executionDomainId, systemGlobalNameTableAddress, systemGlobalNameCount,
				m_systemGlobalBank, base + 4u * globalNameCount);
		}
	}
	if (constantCount != 0u) {
		image->constantBase = restoring ? (*restoredBases)[0] : m_luaHeap.allocateRecord(constantCount * constantSlotBytes, false, 0, 0);
		const ValueSpan constants(m_memory, image->constantBase, constantCount);
		if (!restoring) decodeConstantPool(executionDomainId, constantTableAddress, constants);
		image->constPool = constants;
		for (u32 slot = 0; slot < constantCount; ++slot) {
			if (constants.tag(slot) != ValueTag::String) continue;
			const StringId id = constants.payload(slot);
			if (isRamStringId(id)) image->constantStringRoots.push_back(id);
		}
	}
	installTableTemplates(*image, templateAddress, templateCount, restoring);
	return image;
}

void CPU::admitImageReplacement(const Blua32ExecutionImage& image, std::vector<u32>& retainedCaptures) {
	const auto* previous = m_executionImagesByDomain[static_cast<size_t>(image.executionDomainId + 1)].get();
	struct Admission {
		const CPU& cpu;
		const Memory& memory;
		const GcHeap& heap;
		const Blua32ExecutionImage* previous;
		const Blua32ExecutionImage& image;
		std::vector<u32>& captures;
	} admission{*this, m_memory, m_heap, previous, image, retainedCaptures};
	// A dormant coroutine may not have a host Thread view. Walk the allocated
	// records before changing banks or rebinding any retained frame view.
	m_heap.visitObjectRecords(&admission, [](void* context, u32 address) {
		const auto& [cpu, memory, heap, previous, image, captures] = *static_cast<const Admission*>(context);
		const u8 kind = memory.readRamRecordByte(address);
		if (kind == static_cast<u8>(ValueTag::Closure)) {
			const ClosureRecord::BindingFlags binding{memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)};
			if (binding.latched() || binding.domain() != image.executionDomainId || heap.sweepGarbage(address)) return;
			const u32 function = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
			const auto* prior = previous ? previous->romFunctions.find(function) : nullptr;
			const auto* next = image.romFunctions.find(function);
			if (!prior || !next || prior->upvalueCount != next->upvalueCount) {
				throw BMSX_RUNTIME_ERROR("Replacement image does not preserve a retained ROM closure.");
			}
			for (u32 i = 0, count = ClosureRecord::captureCount(memory, address); i < count; ++i) {
				const u32 cell = ClosureRecord::captureAddress(memory, address, i);
				if (memory.readRamRecordByte(cell + UPVALUE_FLAGS) & UPVALUE_IMMUTABLE) captures.push_back(cell);
			}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			next->countNativeClosure();
#endif
		} else if (kind == THREAD_RECORD_KIND && !heap.sweepGarbage(address)) {
			const u32 head = ThreadRecord::read(memory, address, ThreadField::OpenHead);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			OpenCaptureWindows open{head, ThreadRecord::read(memory, address, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK};
#endif
			bool replaced = false;
			// The running frame's position is the thread's; each frame below
			// resumes at the link of the one above it (CPU::readThreadFramePc).
			bool running = true;
			u32 resume = 0u;
			ThreadRecord::forEachFrame(memory, address, [&](const FrameCursor& frame) {
				const bool top = running;
				const u32 aboveResume = resume;
				running = false;
				resume = frame.callerResumeIndex();
				const u32 closure = frame.closure();
				if (ClosureRecord::domain(memory, closure) != image.executionDomainId) return;
				replaced = true;
				const u32 function = ClosureRecord::prototype(memory, closure);
				const u32 pc = top ? ThreadRecord::read(memory, address, ThreadField::Pc)
					: cpu.closureCodeAddress(closure) + aboveResume * INSTRUCTION_BYTES;
				const auto* prior = previous ? previous->romFunctions.find(function) : nullptr;
				const auto* next = image.romFunctions.find(function);
				if ((prior && !next) || (next && ((pc & (INSTRUCTION_BYTES - 1u)) != 0u || !next->contains(pc)))) {
					throw BMSX_RUNTIME_ERROR("Replacement image does not admit a retained frame continuation.");
				}
				if (prior) {
					if (prior->entry.numParams != next->entry.numParams || prior->entry.maxStack != next->entry.maxStack
						|| prior->entry.flags != next->entry.flags || prior->upvalueCount != next->upvalueCount) {
						throw BMSX_RUNTIME_ERROR("Replacement image does not preserve a retained frame layout.");
					}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					if (head) next->retainedOpenSlots = std::max(next->retainedOpenSlots, open.prefix(memory, frame.base, frame.end));
#endif
				}
			});
			// A replacement can introduce a writer to a borrowed slot, not
			// just to slots whose original frame belongs to the new image.
			if (replaced) for (u32 cell = head; cell; cell = memory.readRamRecordWord(cell + UPVALUE_NEXT)) {
				if (memory.readRamRecordByte(cell + UPVALUE_FLAGS) & UPVALUE_IMMUTABLE) captures.push_back(cell);
			}
		}
	});
}

Blua32ExecutionImage* CPU::executionImageForDomain(
	ExecutionDomainId executionDomainId
) {
	const size_t imageIndex = static_cast<size_t>(executionDomainId + 1);
	if (Blua32ExecutionImage* image = m_executionImagesByDomain[imageIndex].get()) {
		return image;
	}
	std::optional<Blua32ExecutionBoot> executionBoot =
		m_executionAddressSpace.resolveDomain(executionDomainId);
	if (!executionBoot) {
		return nullptr;
	}
	std::unique_ptr<Blua32ExecutionImage> image =
		activateExecutionImage(*executionBoot);
	Blua32ExecutionImage* activatedImage = image.get();
	m_executionImagesByDomain[imageIndex] = std::move(image);
	return activatedImage;
}

MappedBusSignals CPU::executionBusSignalsForDomain(ExecutionDomainId executionDomainId) {
	return executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID
		? MAPPED_BUS_MASTER_CPU
		: mappedBusSignalsForCartridgeSlot(static_cast<u32>(executionDomainId));
}

void CPU::latchActiveExecutionImage(ExecutionDomainId domain, Blua32ExecutionImage* image) {
	m_activeExecutionDomainId = domain;
	m_activeExecutionImage = image;
	m_executionBusSignals = executionBusSignalsForDomain(domain);
}

void CPU::switchFrameBank(CallFrame& frame) {
	const auto domain = frame.executionDomain();
	auto* image = executionImageForDomain(domain);
	if (image != frame.executionImage) {
		frame.executionImage = image;
		frame.code = nullptr;
	}
	latchActiveExecutionImage(domain, image);
}

void CPU::replaceExecutionImage(Blua32ExecutionBoot executionBoot) {
	std::unique_ptr<Blua32ExecutionImage>& imageEntry = m_executionImagesByDomain[
		static_cast<size_t>(executionBoot.executionDomainId + 1)
	];
	std::unique_ptr<Blua32ExecutionImage> image =
		activateExecutionImage(executionBoot, std::nullopt, ExecutionImageUpdate::Replace);
	auto previousImage = std::move(imageEntry);
	Blua32ExecutionImage* activatedImage = image.get();
	imageEntry = std::move(image);
	m_unpublishedRomMask &= ~executionDomainBit(activatedImage->executionDomainId);
	if (activatedImage->executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID) {
		m_systemImage = activatedImage;
		m_systemExceptionFunctionAddress = executionBoot.exceptionFunctionAddress;
	}
	if (previousImage) {
		visitThreadViews([&](Thread& thread) {
			// Only the running view caches translation state; a frame below
			// it gets its image and code from its closure when a return resumes it.
			if (auto* frame = thread.currentFrame; frame && frame->executionImage == previousImage.get()) {
				frame->executionImage = activatedImage;
				frame->code = nullptr;
			}
		});
	}
	if (previousImage) releaseImageData(*previousImage);
	if (m_activeExecutionDomainId == activatedImage->executionDomainId) {
		latchActiveExecutionImage(m_activeExecutionDomainId, activatedImage);
		auto* frame = m_activeThread->currentFrame;
		if (frame && !frame->executionImage) frame->executionImage = activatedImage;
	}
}

bool CPU::isExecutionDomainResident(ExecutionDomainId executionDomainId) const {
	return m_executionImagesByDomain[
		static_cast<size_t>(executionDomainId + 1)
	] != nullptr;
}

FunctionPrototype CPU::decodePrototype(const Blua32FunctionRecordLatch& record) const {
	FunctionPrototype result;
	result.functionAddress = record.address;
	result.entry = record.entry;
	result.upvalueTableAddress = record.upvalueTableAddress;
	result.recordUpvalueCount = record.upvalueCount;
	result.executionDomainId = record.image->executionDomainId;
	return result;
}

FunctionPrototype CPU::readClosureBinding(u32 closure) {
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	return ClosureRecord::readBinding(m_memory, closure, binding, executionImageForDomain(binding.domain())->romFunctions);
}

u32 CPU::staticClosureForRecord(const FunctionPrototype& record) {
	u32 first = 0u;
	for (const u32 closure : m_staticClosuresByAddress.find(record.functionAddress)) {
		if ((first == 0u || closure < first) && !m_heap.sweepGarbage(closure)
			&& readClosureBinding(closure) == record)
			first = closure;
	}
	if (first != 0u) return first;
	const u32 closure = allocateClosure(record, 0, true);
	m_staticClosuresByAddress.insert(record.functionAddress, closure);
	return closure;
}

void CPU::retireStaticClosure(u32 address) {
	const u32 prototype = m_memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
	m_staticClosuresByAddress.retire(prototype, address);
}

void CPU::clearExecutionEnvironment() {
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	clearCallStack();
	m_systemGlobalBank.clear();
	m_globalBank.clear();
}

void CPU::setGlobalByKey(StringId key, const Value& value) {
	const u32 slot = m_globalBank.registerName(key, value);
	m_globalBank.writeSlot(slot, value);
}

void CPU::setSystemGlobalByKey(StringId key, const Value& value) {
	const auto slot = m_systemGlobalBank.find(key);
	if (!slot) {
		throw BMSX_RUNTIME_ERROR("System global '" + m_stringPool.toString(key) + "' has no register slot.");
	}
	m_systemGlobalBank.writeSlot(*slot, value);
}

Value CPU::getSystemGlobalByKey(StringId key) const {
	return m_systemGlobalBank.values().get(*m_systemGlobalBank.find(key));
}

Value CPU::getGlobalByKey(StringId key) const {
	const auto slot = m_globalBank.find(key);
	return slot ? m_globalBank.values().get(*slot) : valueNil();
}


void CPU::bindPhysicalFrames(Thread& thread) {
	thread.bindFrameViews();
	if (auto* frame = thread.currentFrame)
		frame->executionImage = m_executionImagesByDomain[static_cast<size_t>(frame->executionDomain() + 1)].get();
}

Thread& CPU::bindThread(u32 address) {
	if (address == m_rootView.address) return m_rootView;
	for (auto& view : m_transferViews) if (view.address == address) return view;
	// A transfer may still borrow the current bank for arguments/results.
	auto& view = m_activeThread == &m_transferViews[0] ? m_transferViews[1] : m_transferViews[0];
	view.select(address);
	bindPhysicalFrames(view);
	return view;
}

void CPU::retireThreadView(u32 address) {
	for (auto& view : m_transferViews) {
		if (view.address != address) continue;
		view.select(0u);
		return;
	}
}

void CPU::rebindRelocatedThread(u32 address) {
	visitThreadViews([&](Thread& thread) {
		if (thread.address != address) return;
		thread.bindStack();
	});
}

void CPU::invalidateMappedWords(u64 key, u32 firstWord, u32 endWord) {
	// Main RAM holds the only writable code.
	if (key < CART_ROM_BASE)
		invalidateRamCode(static_cast<u32>(key) + firstWord * INSTRUCTION_BYTES, static_cast<u32>(key) + endWord * INSTRUCTION_BYTES);
}

void CPU::invalidateMappedRange(u64 firstKey, u64 endKey) {
	const u32 address = static_cast<u32>(firstKey);
	const u32 end = static_cast<u32>(endKey);
	if ((address == SYSTEM_ROM_BASE && end == SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
		|| (address == CART_ROM_BASE && end == CART_ROM_END)) {
		// Replaced media unpublishes the image until its directory is installed again.
		if (auto* resident = m_executionImagesByDomain[mappedPageDomainIndex(firstKey)].get()) {
			m_unpublishedRomMask |= executionDomainBit(resident->executionDomainId);
			refreshAllCode(*resident);
		}
		return;
	}
	if (address >= RAM_BASE && address < CART_ROM_BASE) invalidateRamCode(address, end);
}

PreparedCode& CPU::prepareRomCode(Blua32ExecutionImage& image, u32 version) {
	auto& directory = image.romFunctions;
	auto& prepared = directory.prepared[version];
	const auto& v = directory.versions[version];
	prepared = PreparedCode::create(directory.tableAddress + version * BLUA32_FUNCTION_RECORD_SIZE, v.entry,
		v.constantBase, v.constantCount, static_cast<i32>(version), directory.text + (v.entry.codeAddress - directory.textAddress));
	return *prepared;
}

// Prepared code of a latched RAM function. Its words stay writable: the
// write watch sends a store to them to invalidateMappedWords.
PreparedCode& CPU::ramCode(Blua32ExecutionImage& image, u32 functionAddress, const FunctionEntry& entry) {
	auto& list = image.ramCode[functionAddress];
	for (const auto& code : list) if (code->entry == entry) return *code;
	const u32 offset = entry.codeAddress - RAM_BASE;
	// Latched RAM functions have no function-local constant table.
	list.push_back(PreparedCode::create(functionAddress, entry, 0u, 0u, -1, m_memory.ramData() + offset));
	m_memory.ramWriteWatches().armCodeRange(offset, entry.codeByteCount);
	return *list.back();
}

// The frame's prepared code, bound once per activation or image change. The
// frame's function is its closure's prototype; a RAM function uses the
// closure's latched record, else the published function record.
PreparedCode& CPU::codeForFrame(CallFrame& frame) {
	PreparedCode& code = codeForClosure(*frame.executionImage, frame.closureAddress());
	frame.code = &code;
	return code;
}

PreparedCode& CPU::codeForClosure(Blua32ExecutionImage& image, u32 closure) {
	const u32 functionAddress = ClosureRecord::prototype(m_memory, closure);
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	PreparedCode* code;
	if (const i32 version = image.romFunctions.versionIndex(functionAddress); version >= 0)
		code = &romCode(image, static_cast<u32>(version));
	else if (binding.latched())
		code = &ramCode(image, functionAddress, ClosureRecord::readLatchedEntry(m_memory, closure));
	else {
		if (!readFunctionRecord(image, functionAddress, executionBusSignalsForDomain(image.executionDomainId)))
			throw BMSX_RUNTIME_ERROR("A frame names a function record that is no longer published.");
		code = &ramCode(image, functionAddress, m_functionRecordLatch.entry);
	}
	return *code;
}

// Prepare one word for dispatch: verify the guest word against its function,
// then select its dispatch op. Fails when the word's source is no longer
// backed: unpublished ROM or RAM beyond the bus end.
bool CPU::refreshWord(Blua32ExecutionImage& image, PreparedCode& code, u32 index, bool fuse) {
	const u32 pc = code.firstPc + index * INSTRUCTION_BYTES;
	if (code.version >= 0) {
		if (m_unpublishedRomMask & executionDomainBit(image.executionDomainId)) return false;
	} else {
		if (!m_memory.isRamRange(pc, INSTRUCTION_BYTES)) return false;
		const u32 offset = pc - RAM_BASE;
		m_memory.ramWriteWatches().armWord(offset >> MAPPED_PAGE_BYTE_SHIFT, (offset & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
	}
	const u32 word = verifyInstructionWord(image, code, readLE32(code.source + index * INSTRUCTION_BYTES), pc);
	code.base[index] = word;
	code.words[index] = withDispatchOp(word, selectDispatchOp(image, code, index, pc, word, fuse));
	return true;
}

u8 CPU::selectDispatchOp(Blua32ExecutionImage& image, PreparedCode& code, u32 index, u32 pc, u32 word, bool fuse) {
	const u8 op = instructionOp(word);
	const auto& observed = m_instructionObserver.points[static_cast<size_t>(image.executionDomainId + 1)];
	if (observed.contains(pc)) return dispatchByte(DispatchOp::Observe);
	if (op >= BC_COUNT) return op;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (nativeLoopBranch(op, word)) return dispatchByte(DispatchOp::HotLoop);
	if (index == 0) return dispatchByte(DispatchOp::HotCall);
#endif
	const FusionFirst first = fusionFirst(op);
	if (!fuse || first == FusionFirst::None || index + 1u >= code.length() || observed.contains(pc + INSTRUCTION_BYTES)) return op;
	if (instructionOp(code.words[index + 1u]) == dispatchByte(DispatchOp::Refresh) && !refreshWord(image, code, index + 1u, false)) return op;
	const u8 successor = instructionOp(code.base[index + 1u]);
	if (!bcIsArithmetic(successor)) return op;
	const OpCode second = arithmeticOperation(successor);
	switch (first) {
		case FusionFirst::Shl: return second == OpCode::BXOR ? dispatchByte(DispatchOp::FusedShlBxor) : op;
		case FusionFirst::Add: return second == OpCode::SHL ? dispatchByte(DispatchOp::FusedAddShl) : op;
		default: return second == OpCode::BXOR ? dispatchByte(DispatchOp::FusedShrBxor) : op;
	}
}

// The CALL word was not prepared: its function's code was prepared again or
// its RAM word was written while the callee ran. Verify it as a fetch would.
// A word that is no longer backed selects no results; the caller's next
// fetch reports that fault.
BMSX_NOINLINE u32 CPU::refreshCallWord(CallFrame& caller, PreparedCode& code, u32 index) {
	if (!refreshWord(*caller.executionImage, code, index, false)) return instructionABC(0u, 0u, 0u, static_cast<u32>(encodeFixedValueCount(0)));
	return code.base[index];
}

// Words [first, end) of a function changed or must select their dispatch again.
void CPU::refreshCodeWords(PreparedCode& code, u32 first, u32 end) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	retireNativeInstructionUsers(code, first, end, NativeRetirement::SourceChanged);
#endif
	for (u32 word = first; word < end; ++word) code.setDispatchOp(word, dispatchByte(DispatchOp::Refresh));
}

void CPU::refreshAllCode(Blua32ExecutionImage& image) {
	for (auto& code : image.romFunctions.prepared) if (code) refreshCodeWords(*code, 0u, code->length());
	for (auto& [address, list] : image.ramCode) for (auto& code : list) refreshCodeWords(*code, 0u, code->length());
}

// RAM bytes [address, end) changed: prepare overlapping RAM code again, and a fused predecessor.
void CPU::invalidateRamCode(u32 address, u32 end) {
	for (const auto& image : m_executionImagesByDomain) {
		if (!image) continue;
		for (auto& [record, list] : image->ramCode) for (auto& code : list) {
			if (code->firstPc >= end || code->endPc <= address) continue;
			const u32 changed = (std::max(address, code->firstPc) - code->firstPc) / INSTRUCTION_BYTES;
			const u32 first = changed == 0u ? 0u : changed - 1u;
			const u32 last = (std::min(end, code->endPc) - code->firstPc + INSTRUCTION_BYTES - 1u) / INSTRUCTION_BYTES;
			refreshCodeWords(*code, first, last);
		}
	}
}

void CPU::skipNextInstruction(CallFrame& frame) {
	frame.setPc(frame.pc() + INSTRUCTION_BYTES);
}

// A control transfer into a frame lands on an instruction of the frame's function.
bool CPU::frameAdmitsPc(CallFrame& frame, u32 pc) {
	return (frame.code ? *frame.code : codeForFrame(frame)).admits(pc);
}

bool CPU::readFunctionRecord(
	Blua32ExecutionImage& image,
	u32 address,
	MappedBusSignals busSignals
) {
	auto& latch = m_functionRecordLatch;
	latch.image = &image;
	latch.busSignals = busSignals;
	latch.address = address;
	latch.romBacked = false;
	if (m_unpublishedRomMask & executionDomainBit(image.executionDomainId)) return false;
	if (const auto* version = image.romFunctions.find(address)) {
		latch.romBacked = true;
		latch.entry = version->entry;
		latch.upvalueTableAddress = version->upvalueTableAddress;
		latch.upvalueCount = version->upvalueCount;
		return true;
	}
	// A record outside the published directory latches code in main RAM (the
	// BIOS load() compiler). Its words are verified as they are prepared.
	if ((address & (BLUA32_FUNCTION_ALIGNMENT - 1u)) != 0u || !m_memory.isMappedRamRange(address, BLUA32_FUNCTION_RECORD_SIZE)) return false;
	const u8* record = m_memory.ramData() + (address - RAM_BASE);
	if (readLE32(record + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET) != 0u) return false;
	latch.entry = FunctionEntry::fromRom(record);
	latch.upvalueTableAddress = readLE32(record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
	latch.upvalueCount = readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
	const u32 codeAddress = latch.entry.codeAddress, codeByteCount = latch.entry.codeByteCount;
	return codeByteCount != 0u && ((codeAddress | codeByteCount) & (INSTRUCTION_BYTES - 1u)) == 0u
		&& m_memory.isMappedRamRange(codeAddress, codeByteCount);
}

bool CPU::readFunctionRecordOnBus(
	Blua32ExecutionImage& ambientExecutionImage,
	u32 address,
	MappedBusSignals busSignals
) {
	const std::optional<ExecutionDomainId> executionDomainId =
		m_executionAddressSpace.domainIdOnBus(address, busSignals);
	Blua32ExecutionImage* image = executionDomainId
		? executionImageForDomain(*executionDomainId)
		: &ambientExecutionImage;
	return image && readFunctionRecord(*image, address, busSignals);
}

bool CPU::setProgramHeapFloor(u32 staticEnd) {
	if (m_heapAllocator.setFloor(staticEnd)) return true;
	m_heap.collect();
	return m_heapAllocator.setFloor(staticEnd);
}

void CPU::executeFunctionAddress(u32 functionAddress) {
	// The target image's static storage must be free of live heap pages before
	// its activation or startup can write there.
	const auto targetDomainId = m_executionAddressSpace.domainIdOnBus(functionAddress, MAPPED_BUS_MASTER_CPU);
	std::optional<u32> staticEnd;
	if (!targetDomainId) {
		staticEnd = m_activeExecutionImage->staticEnd;
	} else if (const auto targetBoot = m_executionAddressSpace.resolveDomain(*targetDomainId)) {
		staticEnd = targetBoot->staticEnd;
	}
	if (staticEnd && !setProgramHeapFloor(*staticEnd)) {
		hardHalt();
		return;
	}
	if (!readFunctionRecordOnBus(
		*m_activeExecutionImage,
		functionAddress,
		MAPPED_BUS_MASTER_CPU
	)
		|| (m_functionRecordLatch.entry.flags & BLUA32_FUNCTION_STATIC) == 0u) {
		hardHalt();
		return;
	}
	clearCallStack();
	latchActiveExecutionImage(m_functionRecordLatch.image->executionDomainId, m_functionRecordLatch.image);
	m_programExecutionDomainId = m_functionRecordLatch.image->executionDomainId;
	m_cop0Words[COP0_STATUS] = m_functionRecordLatch.image->executionDomainId >= 0
		? CPU_STATUS_CART_ENTRY
		: CPU_STATUS_SYSTEM_ENTRY;
	m_interruptEventPending = false;
	m_runSignals &= ~(RunMemoryBlocked | RunHardHalted | RunYield | RunWaitingInterrupt);
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_pendingAllocation = {};
	u32 closure = staticClosureForRecord(decodePrototype(m_functionRecordLatch));
	pushFrame(closure, {}, {});
}

void CPU::beginCompletionCall(u32 closure, BuiltinArgsView args) {
	if (allocationParked()) throw BMSX_RUNTIME_ERROR("Pending CPU work must retire before replacing code execution.");
	if (m_unpublishedRomMask != 0u)
		throw BMSX_RUNTIME_ERROR("Installed ROM must be published before CPU execution.");
	auto roots = acquireLocalRoots();
	trackLocalRoot(valueClosure(closure));
	for (size_t index = 0; index < args.size(); ++index) trackLocalRoot(args[index]);
	m_heap.finishFinalMark();
	// Call injection takes over the physical instruction stream. The suspended
	// frame retains its PC; an unaccepted endpoint access must not follow it.
	abortStalledMemoryWrite();
	// The input span may borrow the completion latch being cleared below.
	args = BuiltinArgsView(m_localRoots.data() + m_localRoots.size() - args.size(), args.size());
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	m_completionThreadAddress = m_activeThread->address;
	// A host call runs the CPU: it ends a wait, as an exception entry does.
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
	pushFrame(closure, args, {}, FRAME_COMPLETION);
}

void CPU::beginCompletionCallInExecutionDomain(
	ExecutionDomainId executionDomainId,
	u32 functionAddress
) {
	if (allocationParked()) throw BMSX_RUNTIME_ERROR("Pending CPU work must retire before replacing code execution.");
	m_heap.finishFinalMark();
	if (!readFunctionRecord(*executionImageForDomain(executionDomainId), functionAddress, executionBusSignalsForDomain(executionDomainId))) {
		hardHalt();
		return;
	}
	beginCompletionCall(staticClosureForRecord(decodePrototype(m_functionRecordLatch)));
}

void CPU::requirePublishedState() const {
	if (m_runKind != CpuRunKind::Idle)
		throw BMSX_RUNTIME_ERROR("CPU state is not published during an active execution grant.");
}

CpuRuntimeState CPU::captureRuntimeState(std::vector<Value> completionStorage) const {
	requirePublishedState();
	CpuRuntimeState state;
	state.rootThreadAddress = m_rootView.address;
	state.activeThreadAddress = m_activeThread->address;
	state.completionThreadAddress = m_completionThreadAddress;
	state.systemGlobals = m_systemGlobalBank.captureState();
	state.globals = m_globalBank.captureState();
	state.executionCartridgeSlot = m_activeExecutionDomainId;
	state.programExecutionDomainId = m_programExecutionDomainId;
	completionStorage.resize(m_completionValueCount);
	for (size_t i = 0; i < m_completionValueCount; ++i)
		completionStorage[i] = m_completionValues.get(i);
	state.completionValues = std::move(completionStorage);
	state.stringIndexTable = m_heap.stringIndexTable;
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if (m_executionImagesByDomain[index]) {
			state.executionResidencyMask |= 1u << index;
			state.constantPoolBases[index] = m_executionImagesByDomain[index]->constantBase;
			state.globalMapBases[index] = m_executionImagesByDomain[index]->globalMapBase;
		}
	}
	state.hardHalted = (m_runSignals & RunHardHalted) != 0u;
	state.lastExecutionDomainId = m_lastExecutionDomainId;
	state.lastPc = lastPc;
	state.waitingForInterrupt = (m_runSignals & RunWaitingInterrupt) != 0u;
	state.interruptEventPending = m_interruptEventPending;
	state.memoryWriteBlocked = (m_runSignals & RunMemoryBlocked) != 0u;
	state.memoryWriteBlockedAddress = m_memoryWriteBlockedAddress;
	state.pendingMemory = m_pendingMemory;
	state.pendingAllocation = m_pendingAllocation;
	state.statusWord = m_cop0Words[COP0_STATUS];
	state.causeWord = m_cop0Words[COP0_CAUSE];
	state.epcWord = m_cop0Words[COP0_EPC];
	state.badAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
	state.luaFaultReasonWord = m_cop0Words[COP0_LUA_FAULT_REASON];
	state.exceptionDomainWord = m_exceptionDomainWord;
	state.nmiReturnCauseWord = m_nmiReturnCauseWord;
	state.nmiReturnEpcWord = m_nmiReturnEpcWord;
	state.nmiReturnBadAddressWord = m_nmiReturnBadAddressWord;
	state.nmiReturnLuaFaultReasonWord = m_nmiReturnLuaFaultReasonWord;
	state.nmiReturnExceptionDomainWord = m_nmiReturnExceptionDomainWord;
	state.nonMaskableInterruptPending = (m_runSignals & RunNonMaskableInterrupt) != 0u;
	state.yieldRequested = (m_runSignals & RunYield) != 0u;
	return state;
}

void CPU::restoreRuntimeState(const CpuRuntimeState& state) {
	requirePublishedState();
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	clearNativeContinuationBindings();
#endif
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
	m_staticClosuresByAddress.clear();
	m_rootView.select(state.rootThreadAddress);
	for (auto& view : m_transferViews) view.select(0u);
	m_activeThread = &m_rootView;
	m_memory.clearMappedPageWriteWatches();
	for (auto& image : m_executionImagesByDomain) {
		image.reset();
	}
	m_systemGlobalBank.bind(state.systemGlobals);
	m_globalBank.bind(state.globals);
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if ((state.executionResidencyMask & (1u << index)) != 0u) {
			const auto boot = m_executionAddressSpace.resolveDomain(static_cast<ExecutionDomainId>(index) - 1);
			m_executionImagesByDomain[index] = activateExecutionImage(*boot, std::array{state.constantPoolBases[index], state.globalMapBases[index]});
		}
	}
	// Rebuild the weak index and seed the new image's closure profile in
	// the same inventory pass, independently of the restored sweep cursor.
	m_heap.visitObjectRecords(this, [](void* context, u32 address) {
		auto& cpu = *static_cast<CPU*>(context);
		const auto kind = cpu.m_memory.readRamRecordByte(address);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (kind == THREAD_RECORD_KIND && !cpu.m_heap.sweepGarbage(address)) {
			const u32 head = ThreadRecord::read(cpu.m_memory, address, ThreadField::OpenHead);
			if (!head) return;
			OpenCaptureWindows open{head, ThreadRecord::read(cpu.m_memory, address, ThreadField::StackBlock) & RAM_RECORD_WORD_MASK};
			ThreadRecord::forEachFrame(cpu.m_memory, address, [&](const FrameCursor& frame) {
				const u32 prefix = open.prefix(cpu.m_memory, frame.base, frame.end);
				if (!prefix) return;
				const auto domain = ClosureRecord::domain(cpu.m_memory, frame.closure());
				const auto& image = cpu.m_executionImagesByDomain[domain + 1];
				const u32 function = ClosureRecord::prototype(cpu.m_memory, frame.closure());
				if (const auto* v = image ? image->romFunctions.find(function) : nullptr)
					v->retainedOpenSlots = std::max(v->retainedOpenSlots, prefix);
			});
			return;
		}
#endif
		if (kind != static_cast<u8>(ValueTag::Closure)) return;
		const ClosureRecord::BindingFlags binding{cpu.m_memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)};
		const bool canonical = binding.bits & CLOSURE_CANONICAL;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (!canonical && binding.latched()) return;
#else
		if (!canonical) return;
#endif
		if (cpu.m_heap.sweepGarbage(address)) return;
		const u32 function = cpu.m_memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
		if (canonical) cpu.m_staticClosuresByAddress.insert(function, address);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (!binding.latched()) {
			const auto& image = cpu.m_executionImagesByDomain[binding.domain() + 1];
			if (const auto* v = image ? image->romFunctions.find(function) : nullptr) v->countNativeClosure();
		}
#endif
	});
	m_systemImage = m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)].get();
	Blua32ExecutionImage* executionImage = m_executionImagesByDomain[static_cast<size_t>(state.executionCartridgeSlot + 1)].get();
	latchActiveExecutionImage(state.executionCartridgeSlot, executionImage);

	bindPhysicalFrames(m_rootView);
	m_activeThread = &bindThread(state.activeThreadAddress);
	if (auto* current = m_activeThread->currentFrame) current->executionImage = m_activeExecutionImage;
	m_completionThreadAddress = state.completionThreadAddress;

	m_heap.stringIndexTable = state.stringIndexTable;
	m_completionValues.reserveCapacity(state.completionValues.size());
	for (Value value : state.completionValues) m_completionValues.set(m_completionValueCount++, value);
	m_programExecutionDomainId = state.programExecutionDomainId;
	m_lastExecutionDomainId = state.lastExecutionDomainId;
	lastPc = state.lastPc;
	m_interruptEventPending = state.interruptEventPending;
	m_memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
	m_pendingMemory = state.pendingMemory;
	m_pendingAllocation = state.pendingAllocation;
	m_cop0Words[COP0_STATUS] = state.statusWord;
	m_cop0Words[COP0_CAUSE] = state.causeWord;
	m_cop0Words[COP0_EPC] = state.epcWord;
	m_cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
	m_cop0Words[COP0_LUA_FAULT_REASON] = state.luaFaultReasonWord;
	m_exceptionDomainWord = state.exceptionDomainWord;
	m_nmiReturnCauseWord = state.nmiReturnCauseWord;
	m_nmiReturnEpcWord = state.nmiReturnEpcWord;
	m_nmiReturnBadAddressWord = state.nmiReturnBadAddressWord;
	m_nmiReturnLuaFaultReasonWord = state.nmiReturnLuaFaultReasonWord;
	m_nmiReturnExceptionDomainWord = state.nmiReturnExceptionDomainWord;
	m_runSignals = (state.hardHalted ? RunHardHalted : 0u)
		| (state.waitingForInterrupt ? RunWaitingInterrupt : 0u)
		| (state.memoryWriteBlocked ? RunMemoryBlocked : 0u)
		| (state.nonMaskableInterruptPending ? RunNonMaskableInterrupt : 0u)
		| (state.yieldRequested ? RunYield : 0u);
}

void CPU::requestYield() {
	m_runSignals |= RunYield;
}

void CPU::haltUntilIrq() {
	if (m_interruptEventPending) {
		m_interruptEventPending = false;
		return;
	}
	m_runSignals = (m_runSignals & ~RunYield) | RunWaitingInterrupt;
}

void CPU::hardHalt() {
	m_runSignals = (m_runSignals & ~(RunYield | RunWaitingInterrupt)) | RunHardHalted;
}


void CPU::callBuiltinFunction(BuiltinFunctionId id, BuiltinArgsView args, BuiltinResults& out, int resultLimit) {
	switch (id) {
		case BuiltinFunctionId::Next:
			runBuiltinNextValue(args[0], args[1], out);
			break;
		case BuiltinFunctionId::Type:
			out.push_back(valueString(m_stringPool.intern(valueTypeNameForLua(args[0]))));
			break;
		case BuiltinFunctionId::NumberType:
			out.push_back(valueIsNumber(args[0])
				? valueString(m_stringPool.intern(valueIsInteger(args[0]) ? "integer" : "float"))
				: valueNil());
			break;
		case BuiltinFunctionId::Metafield: {
			const Value key = args[0], target = args[1];
			if (args.size() < 2 || !valueIsString(key)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueIsTable(target) ? TableRecord(m_heap, valuePayload(target)).metatableField(asStringId(key)) : valueNil());
			break;
		}
		case BuiltinFunctionId::SetMetatable: {
			const Value target = args[0], metatable = args[1];
			if (args.size() < 2 || !valueIsTable(target) || (!valueIsTable(metatable) && !isNil(metatable)))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			TableRecord table(m_heap, valuePayload(target));
			if (!isNil(table.metatableField(m_heap.metatableKey))) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			table.setMetatableAddress(valueIsTable(metatable) ? valuePayload(metatable) : 0u);
			out.push_back(target);
			break;
		}
		case BuiltinFunctionId::ToInteger:
		case BuiltinFunctionId::GetMetatable:
		case BuiltinFunctionId::RawGet: {
			Value result;
			if (!executeBuiltinLeaf(id, args, result)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(result);
			break;
		}
		case BuiltinFunctionId::RawSet:
			runBuiltinRawSet(args, out);
			break;
		case BuiltinFunctionId::TableJoin:
			runBuiltinTableJoin(args, out); break;
		case BuiltinFunctionId::StringFind:
			m_patternMatcher.findOrMatch(args, out, true); break;
		case BuiltinFunctionId::StringMatch:
			m_patternMatcher.findOrMatch(args, out, false); break;
		case BuiltinFunctionId::StringSearch:
			m_patternMatcher.searchStep(args, out); break;
		case BuiltinFunctionId::StringFormat:
			m_stringFormatter.run(args, out); break;
		case BuiltinFunctionId::TablePack: {
			const auto n = static_cast<u32>(args.size());
			auto table = createTable(n, 1);
			if (n) {
				// Fresh, current-white and sized for the complete argument list.
				auto array = table.values(n);
				for (u32 i = 0; i < n; ++i) array[i] = args[i];
			}
			table.setStringKey(m_heap.packCountKey, valueInteger(n));
			out.push_back(valueTable(table.address()));
			break;
		}
		case BuiltinFunctionId::TableCreate: {
			// Lua 5.5 table.create(nseq [, nrec]); LuaJIT table.new (lib_table.c
			// lj_tab_new). Presizes both parts so filling the table never rehashes.
			// A size no RAM could hold is refused before the byte count can wrap.
			i32 nseq, nrec = 0;
			if (args.size() < 1 || !valueToInteger(args[0], nseq) || nseq < 0
				|| (args.size() > 1 && !isNil(args[1]) && (!valueToInteger(args[1], nrec) || nrec < 0)))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (static_cast<u32>(nseq) > MAIN_RAM_SIZE / sizeof(Value) || static_cast<u32>(nrec) > MAIN_RAM_SIZE / HASH_NODE_BYTES)
				throw LuaOutOfMemorySignal{};
			out.push_back(valueTable(createTable(nseq, nrec).address()));
			break;
		}
		case BuiltinFunctionId::TableCopy: {
			const Value source = args[0];
			if (!valueIsTable(source)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueTable(asTable(source, m_heap).copyOwn().address()));
			break;
		}
		case BuiltinFunctionId::GetGlobal:
			if (!valueIsString(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(getGlobalByKey(asStringId(args[0])));
			break;
		case BuiltinFunctionId::SetGlobal:
			if (!valueIsString(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			setGlobalByKey(asStringId(args[0]), args[1]);
			break;
		case BuiltinFunctionId::Select:
			runBuiltinSelect(args, out, resultLimit);
			break;
		case BuiltinFunctionId::FrameCount:
		case BuiltinFunctionId::FrameHeader:
		case BuiltinFunctionId::GetFrameRegister:
		case BuiltinFunctionId::SetFrameRegister:
		case BuiltinFunctionId::GetFrameUpvalue:
		case BuiltinFunctionId::SetFrameUpvalue:
			ThreadRecord::invokeDiagnostic(m_heap, {this, [](const void* cpu, u32 thread, u32 index) {
				return static_cast<const CPU*>(cpu)->readThreadFramePc(thread, index);
			}}, id, args, out);
			break;
		case BuiltinFunctionId::StringChar:
			runBuiltinStringChar(args, out);
			break;
		case BuiltinFunctionId::ScalarLiteral: {
			const auto v = args[0];
			if (valueTag(v) >= ValueTag::String) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const std::string text = valueIsFloat(v) ? formatFloatLiteral(valuePayload(v))
				: valueIsInteger(v) && valuePayload(v) == 0x80000000u ? "0x80000000" : valueToString(v, m_stringPool);
			out.push_back(valueString(m_stringPool.intern(text)));
			break;
		}
		case BuiltinFunctionId::Presentation: {
			if (args.size() == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto v = args[0];
			if (valueIsString(v)) { out.push_back(v); break; }
			if (valueTag(v) < ValueTag::String) {
				if (valueIsNumber(v)) {
					char text[MAX_NUMBER_TEXT_BYTES];
					out.push_back(valueString(m_stringPool.intern(writeNumberText(text, v))));
				} else out.push_back(valueString(m_stringPool.intern(valueToString(v, m_stringPool))));
				break;
			}
			Value name = valueNil();
			if (valueIsTable(v)) {
				const auto meta = TableRecord(m_heap, valuePayload(v)).metatableAddress();
				if (meta) {
					const TableRecord mt(m_heap, meta);
					const Value method = mt.getStringKey(m_heap.toStringKey);
					if (!isNil(method)) { out.push_back(valueNil()); out.push_back(method); break; }
					name = mt.getStringKey(m_heap.nameKey);
				}
			}
			// A user-supplied __name is unbounded. Firmware joins it with the
			// bounded identity suffix using resumable string concatenation.
			char text[32]; char* cursor = text;
			if (!valueIsString(name)) {
				cursor = std::ranges::copy(std::string_view(valueTypeNameForLua(v)), cursor).out;
				*cursor++ = ':'; *cursor++ = ' ';
			}
			*cursor++ = '0'; *cursor++ = 'x';
			const auto end = std::to_chars(cursor, text + sizeof(text), valuePayload(v), 16).ptr;
			out.push_back(valueString(m_stringPool.intern(std::string_view(text, end - text))));
			if (valueIsString(name)) out.push_back(name);
			break;
		}
		case BuiltinFunctionId::ParseNumber:
			out.push_back(valueIsString(args[0]) ? scanNumeral(m_stringPool.bytes(asStringId(args[0]))) : valueNil());
			break;
		case BuiltinFunctionId::RawEqual:
			if (args.size() < 2) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueBool(valuesEqual(args[0], args[1])));
			break;
		case BuiltinFunctionId::AsString: {
			const auto v = args[0];
			out.push_back(valueIsString(v) ? v : valueNil());
			break;
		}
		case BuiltinFunctionId::RandomSeed:
		case BuiltinFunctionId::RandomDraw: {
			const auto address = static_cast<u32>(integerOperand(args[0]));
			if ((address & 3u) || !m_memory.isMappedRamRange(address, LuaRandom::stateBytes))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const u32 offset = address - RAM_BASE;
			u8* p = m_memory.ramData() + offset;
			if (id == BuiltinFunctionId::RandomSeed) {
				LuaRandom::seed(p, integerOperand(args[1]), integerOperand(args[2]));
			} else {
				const u64 bits = LuaRandom::draw(p);
				out.push_back(isTruthy(args[1]) ? valueFloat(static_cast<float>(bits >> 40) * 0x1p-24f)
					: valueInteger(static_cast<i32>(bits)));
			}
			m_memory.invalidateRamWrite(offset, LuaRandom::stateBytes);
			break;
		}
		case BuiltinFunctionId::StringReplacement: {
			const Value repl = args[0];
			if (valueIsTable(repl)) {
				out.push_back(valueNil());
				out.push_back(repl);
			} else if (!valueIsClosure(repl) && !valueIsBuiltinFunction(repl)) {
				out.push_back(valueString(libraryString(repl, m_stringPool)));
			}
			break;
		}
		case BuiltinFunctionId::CheckString:
			out.push_back(valueString(libraryString(args[0], m_stringPool)));
			break;
		case BuiltinFunctionId::StringFromBytes: {
			i32 address, count;
			if (args.size() < 2 || !valueToInteger(args[0], address) || !valueToInteger(args[1], count) ||
				count < 0)
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			Span<const u8> span;
			if (count != 0 && !m_memory.bindMappedReadView(static_cast<u32>(address), static_cast<u32>(count), MAPPED_BUS_MASTER_CPU, span))
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			const auto bytes = span.empty() ? std::string_view{} : std::string_view{reinterpret_cast<const char*>(span.data()), span.size()};
			out.push_back(valueString(m_stringPool.intern(bytes)));
			break;
		}
		case BuiltinFunctionId::StringSub: {
			const auto slice = StringRange::select(m_stringPool, args, false);
			out.push_back(valueString(slice.count == slice.length ? slice.id : m_stringPool.internSlice(slice.id, slice.first, slice.count)));
			break;
		}
		case BuiltinFunctionId::SetStringIndex:
			if (!valueIsTable(args[0])) {
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			m_heap.writeRoot(args[0]);
			m_heap.stringIndexTable = args[0];
			break;
		case BuiltinFunctionId::CoroutineCreate: {
			if (args.empty() || !valueIsClosure(args[0])) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueThread(createThread(asClosure(args[0]))));
			break;
		}
		case BuiltinFunctionId::CoroutineRunning:
			out.push_back(valueThread(m_activeThread->address));
			out.push_back(valueBool(m_activeThread == &m_rootView));
			break;
		case BuiltinFunctionId::CoroutineStatus:
		case BuiltinFunctionId::CoroutineIsYieldable: {
			const u32 address = args.empty() && id == BuiltinFunctionId::CoroutineIsYieldable ? m_activeThread->address
				: !args.empty() && valueIsThread(args[0]) ? asThread(args[0], m_heap) : 0u;
			if (address == 0u) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			if (id == BuiltinFunctionId::CoroutineIsYieldable) out.push_back(valueBool(coroutineYieldable(address)));
			else out.push_back(valueInteger(ThreadRecord::read(m_memory, address, ThreadField::Status)));
			break;
		}
		case BuiltinFunctionId::CoroutineClose:
		case BuiltinFunctionId::CoroutineResume:
		case BuiltinFunctionId::CoroutineYield:
			throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		case BuiltinFunctionId::Error:
			throw LuaThrownValueError(args[0]);
		case BuiltinFunctionId::StringByte:
		case BuiltinFunctionId::PCall:
		case BuiltinFunctionId::XPCall:
			BMSX_UNREACHABLE(); // Direct result placement at the call site.
	}
}

u32 CPU::createThread(u32 entry) {
	const u32 address = m_luaHeap.allocateThreadRecord(entry);
	trackLocalRoot(valueThread(address));
	return address;
}

bool CPU::coroutineYieldable(u32 address) const {
	if (address == m_rootView.address) return false;
	const auto layout = ThreadRecord::storageLayout(m_memory, address);
	u32 kinds = 0u;
	ThreadRecord::forEachFrame(m_memory, address, [&](const FrameCursor& frame) { kinds |= frame.flags(); });
	if ((kinds & (FRAME_EXCEPTION | FRAME_COMPLETION)) != 0u) return false;
	const u32 depth = ThreadRecord::count(m_memory, address, ThreadField::ProtectedDepth);
	for (u32 i = 0; i < depth; ++i) {
		const u32 flags = m_memory.readRamRecordWord(layout.protectedAddress(i) + static_cast<u32>(ProtectedField::Flags));
		const auto kind = static_cast<ProtectedCallKind>(flags & PROTECTED_CALL_KIND_MASK);
		if (kind == ProtectedCallKind::XPCallHandler || kind == ProtectedCallKind::CloseThread) return false;
	}
	return true;
}

void CPU::returnToResumer(const CallValueSource& source, bool succeeded) {
	Thread* thread = m_activeThread;
	auto roots = acquireLocalRoots();
	trackLocalRoot(valueThread(thread->address));
	Thread* resumer = &bindThread(thread->resumer());
	m_activeThread = resumer;
	resumeFrameBank();
	resumer->setStatus(ThreadStatus::Running);
	CallFrame& caller = *resumer->currentFrame;
	const auto result = resumer->transferResult();
	const int count = result.selected(source.count + 1);
	if (result.isOperator()) finishOperatorResult(caller, result, valueBool(succeeded));
	else if (count > 0) {
		ensureRegisterCapacity(caller, result.base + count - 1);
		const auto values = source.values();
		caller.registers.setPrimitive(result.base, succeeded ? ValueTag::True : ValueTag::False);
		const int copied = std::min(source.count, count - 1);
		values.placeInto(caller.registers, result.base + 1, copied, count - 1 - copied);
	}
	if (!result.isOperator()) caller.placeResultTop(result, count);
	thread->setResumer(0u);
	m_runSignals |= RunThreadSwitch | RunYield;
}

void CPU::runCoroutineTransfer(BuiltinFunctionId id, CallFrame& caller, CallResultPlacement result, const CallValueSource& arguments) {
	Thread* thread = m_activeThread;
	if (id == BuiltinFunctionId::CoroutineYield) {
		if (!coroutineYieldable(thread->address)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		thread->setTransferResult(result);
		thread->setStatus(ThreadStatus::Suspended);
		returnToResumer(arguments, true);
		return;
	}
	const Value targetValue = arguments.values()[0];
	const bool selfClose = id == BuiltinFunctionId::CoroutineClose && !arguments.count;
	if (!selfClose && !valueIsThread(targetValue)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const u32 targetAddress = selfClose ? thread->address : asThread(targetValue, m_heap);
	if (targetAddress == 0u) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto status = static_cast<ThreadStatus>(ThreadRecord::read(m_memory, targetAddress, ThreadField::Status));
	if (id == BuiltinFunctionId::CoroutineClose) {
		if (targetAddress == thread->address) {
			if (thread == &m_rootView || readExceptionReturnFrameDepth() != -1) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			unwindLuaScopes(-1, valueNil());
			return;
		}
		if (status == ThreadStatus::Normal) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		Thread& target = bindThread(targetAddress);
		thread->setTransferResult(result);
		thread->setStatus(ThreadStatus::Normal);
		target.setResumer(thread->address);
		target.setStatus(ThreadStatus::Running);
		m_activeThread = &target;
		resumeFrameBank();
		unwindLuaScopes(-1, target.error());
		m_runSignals |= RunThreadSwitch | RunYield;
		return;
	}
	const bool exceptionActive = readExceptionReturnFrameDepth() != -1;
	if (exceptionActive || (status != ThreadStatus::New && status != ThreadStatus::Suspended)) {
		auto scratch = acquireBuiltinResultScratch();
		BuiltinResults& out = scratch.get();
		out.push_back(valueBool(false));
		out.push_back(valueString(m_stringPool.intern(exceptionActive ? "cannot resume coroutine across a hardware exception" : "cannot resume non-suspended coroutine")));
		writeReturnValues(caller, result, BuiltinArgsView(out.data(), out.size()));
		return;
	}
	const bool fresh = status == ThreadStatus::New;
	Thread* target = &bindThread(targetAddress);
	thread->setTransferResult(result);
	thread->setStatus(ThreadStatus::Normal);
	target->setResumer(thread->address);
	target->setStatus(ThreadStatus::Running);
	m_activeThread = target;
	const auto supplied = arguments.tail(1);
	if (fresh) {
		const u32 closure = target->entry();
		if (supplied.frame) pushFrame(*supplied.frame, closure, supplied.base, supplied.count);
		else pushFrame(closure, supplied.values(), {});
		target->setEntry(0u);
	} else {
		resumeFrameBank();
		CallFrame& frame = *target->currentFrame;
		if (supplied.frame) writeReturnValuesFromRegisters(frame, target->transferResult(), *supplied.frame, supplied.base, supplied.count);
		else writeReturnValues(frame, target->transferResult(), supplied.values());
	}
	m_runSignals |= RunThreadSwitch | RunYield;
}

void CPU::deliverLuaFault(u32 reason, Value error) {
	for (;;) {
		try {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
			if (!handleProtectedCallError(reason, error)) {
				error = propagatedError(error);
				if (!returnThreadError(error)) { enterLuaFaultException(reason, error); return; }
			}
			if (m_returnedConcat.base) finishConcatReturns();
			return;
		}
		catch (const LuaExecutionError& e) { reason = e.reason; error = m_luaFaultErrorValues[reason]; }
		catch (const LuaThrownValueError& e) { reason = LUA_FAULT_REASON_EXPLICIT_ERROR; error = e.value; }
		catch (const LuaOutOfMemorySignal&) { reason = LUA_FAULT_REASON_OUT_OF_MEMORY; error = m_luaFaultErrorValues[reason]; }
	}
}

bool CPU::returnThreadError(Value error) {
	Thread* thread = m_activeThread;
	if (thread->resumer() == 0u) return false;
	u32 kinds = 0u;
	ThreadRecord::forEachFrame(m_memory, thread->address, [&](const FrameCursor& frame) { kinds |= frame.flags(); });
	if ((kinds & (FRAME_EXCEPTION | FRAME_COMPLETION)) != 0u) return false;
	thread->setStatus(ThreadStatus::Failed);
	thread->setError(error);
	returnToResumer({nullptr, &error, 0, 1}, false);
	return true;
}

bool CPU::runBuiltinFunction(BuiltinFunctionId id, CallFrame& frame, CallResultPlacement result, const CallValueSource& arguments) {
	instructionBudgetRemaining -= BUILTIN_CYCLES[static_cast<size_t>(id)];
	if (id == BuiltinFunctionId::PCall || id == BuiltinFunctionId::XPCall) {
		startProtectedCall(id, result, arguments, false);
		return m_returnedConcat.base != 0;
	}
	if (id == BuiltinFunctionId::CoroutineResume || id == BuiltinFunctionId::CoroutineYield || id == BuiltinFunctionId::CoroutineClose) {
		runCoroutineTransfer(id, frame, result, arguments);
		return m_returnedConcat.base != 0;
	}
	if (id == BuiltinFunctionId::StringByte) {
		const auto slice = StringRange::select(m_stringPool, arguments.values(), true, result.limit() == 0);
		writeReturnValues(frame, result, slice, valueString(slice.id));
		return result.isConcat();
	}
	auto outScratch = acquireBuiltinResultScratch();
	BuiltinResults& out = outScratch.get();
	// A builtin can replace the running activation (reset, thread switch). A
	// frame is identified by its thread and base: the view is rebound.
	const Thread* const thread = m_activeThread;
	const u32 base = thread->base();
	callBuiltinFunction(id, arguments.values(), out, result.limit());
	if (m_activeThread == thread && base != 0u && thread->base() == base) {
		writeReturnValues(frame, result, BuiltinArgsView(out.data(), out.size()));
		return result.isConcat();
	}
	return false;
}

void CPU::startProtectedCall(BuiltinFunctionId id, CallResultPlacement result,
	const CallValueSource& arguments, bool returnsToProtectedParent) {
	Value handler = valueNil();
	if (id == BuiltinFunctionId::XPCall) {
		handler = arguments.values()[1];
		if (!valueIsClosure(handler) && !valueIsBuiltinFunction(handler)) {
			throw LuaExecutionError(LUA_FAULT_REASON_XPCALL_HANDLER_NOT_FUNCTION);
		}
	}
	const auto kind = id == BuiltinFunctionId::PCall ? ProtectedCallKind::PCall : ProtectedCallKind::XPCallBody;
	const u32 continuationIndex = m_activeThread->pushProtectedCall(kind, returnsToProtectedParent, result, handler);

	const int targetArgumentOffset = id == BuiltinFunctionId::PCall ? 1 : 2;
	invokeProtectedTarget(continuationIndex, arguments.values()[0], arguments.tail(targetArgumentOffset));
}

void CPU::invokeProtectedTarget(u32 continuationIndex, Value target, const CallValueSource& arguments) {
	if (valueIsClosure(target)) {
		const u32 closure = asClosure(target);
		auto* frame = arguments.frame
			? pushFrame(*arguments.frame, closure, arguments.base, arguments.count)
			: pushFrame(closure, arguments.values(), {});
		if (frame) frame->enterProtected(continuationIndex);
		return;
	}
	if (valueIsBuiltinFunction(target)) {
		const auto builtin = asBuiltinFunctionId(target);
		instructionBudgetRemaining -= BUILTIN_CYCLES[static_cast<size_t>(builtin)];
		if (builtin == BuiltinFunctionId::PCall || builtin == BuiltinFunctionId::XPCall) {
			const auto parent = m_activeThread->protectedResult(continuationIndex);
			const bool implicit = parent.implicit() || (m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::XPCallHandler);
			startProtectedCall(builtin, implicit ? CallResultPlacement{static_cast<i32>(continuationIndex), CallResultPlacement::discard().word}
				: CallResultPlacement::call(parent.base, -1), arguments, true);
			return;
		}
		if (builtin == BuiltinFunctionId::StringByte) {
			const auto slice = StringRange::select(m_stringPool, arguments.values(), true);
			finishProtectedResults(continuationIndex, slice.count, [&]() -> const StringRange& { return slice; }, true, valueString(slice.id));
			return;
		}
		auto resultsScratch = acquireBuiltinResultScratch();
		BuiltinResults& results = resultsScratch.get();
		callBuiltinFunction(builtin, arguments.values(), results, -1);
		finishProtectedCall(continuationIndex, {nullptr, results.data(), 0, static_cast<int>(results.size())}, true);
		return;
	}
	if (valueIsTable(target)) {
		// The invocation happens in the running frame. Register arguments are
		// the issuer's, and the issuer then runs (startProtectedCall); a
		// handler takes detached arguments above frames an error has not
		// discarded yet, so its issuer may lie below them and has no view.
		CallFrame* const running = m_activeThread->currentFrame;
		if (!running) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		invokeCallableTable(*running, {}, target, arguments, continuationIndex, false);
		return;
	}
	throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

void CPU::finishProtectedCall(u32 continuationIndex, const CallValueSource& source, bool inIssuer) {
	// Source stack windows can move when the result window grows.
	finishProtectedResults(continuationIndex, source.count, [&] { return source.values(); }, inIssuer);
}

template<class Read>
void CPU::finishProtectedResults(u32 continuationIndex, int produced, Read read, bool inIssuer, Value root) {
	const auto kind = static_cast<ProtectedCallKind>(m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK);
	if (kind >= ProtectedCallKind::XPCallHandler) {
		if (inIssuer && kind != ProtectedCallKind::XPCallHandler) { m_activeThread->setProtectedDepth(continuationIndex); return; }
		finishUnwindMethod(continuationIndex, kind, kind == ProtectedCallKind::XPCallHandler && produced ? read()[0] : valueNil());
		return;
	}
	if (finishImplicitProtectedHandler(continuationIndex, true, inIssuer)) return;
	CallFrame& caller = protectedCaller(continuationIndex);
	const auto result = m_activeThread->protectedResult(continuationIndex);
	const int count = result.selected(produced + 1);
	if (result.isOperator()) {
		finishOperatorResult(caller, result, valueBool(true));
		finishProtectedContinuation(continuationIndex, count, inIssuer);
		return;
	}
	if (count > 0) {
		auto& registers = ensureRegisterCapacity(caller, result.base + count - 1, root);
		const int copied = std::min(produced, count - 1);
		// A nested continuation may consume the caller's own result window.
		// Move it before publishing the status over the first source slot.
		read().placeInto(registers, result.base + 1, copied, 0);
		registers.setPrimitive(result.base, ValueTag::True);
		registers.clear(result.base + 1 + copied, count - 1 - copied);
	}
	caller.placeResultTop(result, count);
	finishProtectedContinuation(continuationIndex, count, inIssuer);
}

void CPU::finishProtectedCallWithError(u32 continuationIndex, Value errorValue) {
	if (finishImplicitProtectedHandler(continuationIndex, false)) return;
	CallFrame& caller = protectedCaller(continuationIndex);
	const auto result = m_activeThread->protectedResult(continuationIndex);
	const i32 callBase = result.base;
	const int resultCount = result.selected(2);
	m_activeThread->setProtectedDepth(continuationIndex);
	auto roots = acquireLocalRoots();
	trackLocalRoot(errorValue);
	if (result.isOperator()) {
		finishOperatorResult(caller, result, valueBool(false));
		finishProtectedContinuation(continuationIndex, resultCount);
		return;
	}
	if (resultCount > 0) {
		ValueSpan& registers = ensureRegisterCapacity(caller, callBase + resultCount - 1);
		registers.setPrimitive(callBase, ValueTag::False);
		if (resultCount > 1) {
			registers.set(static_cast<size_t>(callBase + 1), errorValue);
			registers.clear(callBase + 2, resultCount - 2);
		}
	}
	caller.placeResultTop(result, resultCount);
	finishProtectedContinuation(continuationIndex, resultCount);
}

bool CPU::finishImplicitProtectedHandler(u32 continuationIndex, bool succeeded, bool inIssuer) {
	const u32 flags = m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags);
	if ((flags & PROTECTED_CALL_PARENT) == 0u || !m_activeThread->protectedResult(continuationIndex).implicit()) return false;
	// The enclosing implicit xpcall receives only its handler's first value.
	// A nested protected builtin delivers its status directly, without staging
	// it in the caller's live operand window or charging a write not performed.
	m_activeThread->setProtectedDepth(continuationIndex);
	const Value status = valueBool(succeeded);
	finishProtectedCall(m_activeThread->protectedResult(continuationIndex).base, {nullptr, &status, 0, 1}, inIssuer);
	return true;
}

CallFrame& CPU::protectedCaller(u32 continuationIndex) {
	if (auto* frame = m_activeThread->protectedCaller(continuationIndex)) return *frame;
	throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
}

void CPU::finishProtectedContinuation(u32 continuationIndex, int resultCount, bool inIssuer) {
	const u32 flags = m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags);
	m_activeThread->setProtectedDepth(continuationIndex);
	if ((flags & PROTECTED_CALL_PARENT) != 0) {
		const i32 callBase = static_cast<i32>(m_activeThread->protectedWord(continuationIndex, ProtectedField::Base));
		finishProtectedCall(continuationIndex - 1, {&protectedCaller(continuationIndex), nullptr, callBase, resultCount}, inIssuer);
	}
}

void CPU::runBuiltinNextValue(Value target, Value key, BuiltinResults& out) {
	if (!valueIsTable(target)) {
		throw LuaExecutionError(LUA_FAULT_REASON_ITERATE_NON_TABLE);
	}
	Value nextKey;
	Value nextValue;
	TableRecord(m_heap, valuePayload(target)).nextEntry(key, nextKey, nextValue);
	out.push_back(nextKey);
	if (!isNil(nextKey)) out.push_back(nextValue);
}

bool CPU::stepTableIterator(ValueSpan& registers, int base, int destination, int count) {
	if (registers.tag(base + 2) != ValueTag::KeyIndex || registers.tag(base + 1) != ValueTag::Table) return false;
	Value key, value;
	const u32 cursor = TableRecord(m_heap, registers.payload(base + 1)).nextStoredEntry(
		registers.payload(base + 2), key, value);
	registers.set(destination, key);
	const int placed = count > 1 && cursor != 0 ? 2 : 1;
	if (placed == 2) registers.set(destination + 1, value);
	if (count > placed) registers.clear(destination + placed, count - placed);
	registers.set(base + 2, valueFromTag(ValueTag::KeyIndex, cursor));
	return true;
}

void CPU::runBuiltinRawSet(BuiltinArgsView args, BuiltinResults& out) {
	const Value target = args[0];
	if (!valueIsTable(target) || args.size() < 3) {
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	}
	TableRecord(m_heap, valuePayload(target)).set(args[1], args[2]);
	out.push_back(target);
}

// Return 0 for the "#" selector; a numeric zero is not a valid index.
std::optional<int> CPU::selectArgumentStart(Value selector, int count, bool scanStrings) const {
	if (valueIsString(selector)) {
		const auto text = m_stringPool.bytes(asStringId(selector));
		if (text == "#") return 0;
		if (!scanStrings) return std::nullopt;
		selector = scanNumeral(text);
	}
	int start;
	if (!valueToInteger(selector, start)) return std::nullopt;
	if (start < 0) start += count + 1;
	if (start < 1) return std::nullopt;
	return std::min(start, count + 1);
}

void CPU::runBuiltinSelect(BuiltinArgsView args, BuiltinResults& out, int resultLimit) {
	const int count = static_cast<int>(args.size()) - 1;
	const auto start = selectArgumentStart(args[0], count, true);
	if (!start) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (*start == 0) {
		out.push_back(valueInteger(count));
		return;
	}
	const int available = count + 1 - *start;
	const int produced = resultLimit < 0 ? available : std::min(available, resultLimit);
	for (int index = 0; index < produced; ++index) out.push_back(args[*start + index]);
}

void CPU::runBuiltinStringChar(BuiltinArgsView args, BuiltinResults& out) {
	m_concatBuffer.resize(args.size());
	for (size_t i = 0; i < args.size(); ++i) {
		const auto byte = static_cast<u32>(libraryInteger(args[i], m_stringPool));
		if (byte > 0xffu) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		m_concatBuffer[i] = static_cast<char>(byte);
	}
	out.push_back(valueString(m_stringPool.intern(m_concatBuffer)));
}

void CPU::clearHaltUntilIrq() {
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
}

void CPU::requestNonMaskableInterrupt() {
	// NMI is an edge latch and can preempt the supervisor IRQ root reached
	// immediately before a system-request fence.
	m_runSignals |= RunNonMaskableInterrupt;
}

bool CPU::canAcceptMaskableInterruptLine() const {
	return (m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
		&& m_irqController.hasAssertedMaskableInterruptLine();
}

AcceptedInterruptKind CPU::peekPendingInterrupt() const {
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		return AcceptedInterruptKind::NonMaskable;
	}
	if (canAcceptMaskableInterruptLine()) {
		return AcceptedInterruptKind::Maskable;
	}
	return AcceptedInterruptKind::None;
}

bool CPU::enterPendingInterrupt() {
	if (m_pendingMemory.kind != PendingMemoryKind::None || allocationParked()) return false;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		m_runSignals &= ~RunNonMaskableInterrupt;
		const bool hadHaltLatch = isHaltedUntilIrq();
		const u32 returnCauseWord = m_cop0Words[COP0_CAUSE];
		const u32 returnEpcWord = m_cop0Words[COP0_EPC];
		const u32 returnBadAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
		const u32 returnLuaFaultReasonWord = m_cop0Words[COP0_LUA_FAULT_REASON];
		const u32 returnExceptionDomainWord = m_exceptionDomainWord;
		enterException(
			*m_systemImage,
			m_systemExceptionFunctionAddress,
			CPU_CAUSE_NMI,
			m_activeThread->currentFrame->pc()
		);
		m_nmiReturnCauseWord = returnCauseWord;
		m_nmiReturnEpcWord = returnEpcWord;
		m_nmiReturnBadAddressWord = returnBadAddressWord;
		m_nmiReturnLuaFaultReasonWord = returnLuaFaultReasonWord;
		m_nmiReturnExceptionDomainWord = returnExceptionDomainWord;
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	if (canAcceptMaskableInterruptLine()) {
		Blua32ExecutionImage& image = isUserMode() ? *executionImageForDomain(m_programExecutionDomainId) : *m_systemImage;
		const bool hadHaltLatch = isHaltedUntilIrq();
		enterException(image, image.irqFunctionAddress, CPU_CAUSE_IRQ, m_activeThread->currentFrame->pc());
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	return false;
}

CallFrame* CPU::enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord) {
	interruptedFrame.setPc(m_currentInstructionPc);
	return enterException(*m_systemImage, m_systemExceptionFunctionAddress, causeWord, m_currentInstructionPc);
}

void CPU::enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(interruptedFrame, causeWord);
}

void CPU::enterInstructionFetchException(CallFrame& interruptedFrame, u32 causeWord, u32 pc) {
	instructionBudgetRemaining -= 1;
	interruptedFrame.setPc(pc);
	enterException(*m_systemImage, m_systemExceptionFunctionAddress, causeWord, pc);
}

void CPU::enterLuaFaultException(u32 reason, Value errorValue) {
	m_cop0Words[COP0_LUA_FAULT_REASON] = reason;
	if (auto* frame = enterSynchronousException(*m_activeThread->currentFrame, CPU_CAUSE_CODE_TRAP))
		frame->registers.set(0, errorValue);
}

void CPU::returnFromException(CallFrame& frame) {
	if (isUserMode()) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (!frame.hasControlFlag(FRAME_EXCEPTION)) {
		hardHalt();
		return;
	}
	const bool returnFromNmi = frame.hasControlFlag(FRAME_NMI);
	const u32 returnPc = m_cop0Words[COP0_EPC];
	m_activeThread->setMultres(frame.entryMultres());
	frame.thread->closeUpvalues(frame.stackBase());
	leaveFrame(*m_activeThread);
	resumeFrameBank();
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
		| ((m_cop0Words[COP0_STATUS] >> 2u) & CPU_STATUS_RFE_RESTORE_MASK);
	if (auto* caller = m_activeThread->currentFrame) caller->setPc(returnPc);
	if (returnFromNmi) {
		m_cop0Words[COP0_CAUSE] = m_nmiReturnCauseWord;
		m_cop0Words[COP0_EPC] = m_nmiReturnEpcWord;
		m_cop0Words[COP0_BAD_ADDRESS] = m_nmiReturnBadAddressWord;
		m_cop0Words[COP0_LUA_FAULT_REASON] = m_nmiReturnLuaFaultReasonWord;
		m_exceptionDomainWord = m_nmiReturnExceptionDomainWord;
	}
	if (auto* caller = m_activeThread->currentFrame; caller && caller->executionImage
		&& !frameAdmitsPc(*caller, returnPc)) {
		m_cop0Words[COP0_BAD_ADDRESS] = returnPc;
		const auto cause = (returnPc & (INSTRUCTION_BYTES - 1u)) != 0u
			? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR;
		enterInstructionFetchException(*caller, cause, returnPc);
	}
}

CallFrame* CPU::enterException(
	Blua32ExecutionImage& vectorImage,
	u32 functionAddress,
	u32 causeWord,
	u32 epcWord
) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
	m_exceptionDomainWord = static_cast<u32>(m_activeExecutionDomainId);
	m_cop0Words[COP0_EPC] = epcWord;
	m_cop0Words[COP0_CAUSE] = causeWord;
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
		| ((m_cop0Words[COP0_STATUS] << 2u) & CPU_STATUS_MODE_STACK_MASK);
	clearHaltAfterAcceptedInterrupt();
	if (!readFunctionRecordOnBus(vectorImage, functionAddress, executionBusSignalsForDomain(vectorImage.executionDomainId))) {
		hardHalt();
		return nullptr;
	}
	try {
		u32 closure = staticClosureForRecord(decodePrototype(m_functionRecordLatch));
		return pushFrame(closure, {}, {}, FRAME_EXCEPTION | (causeWord == CPU_CAUSE_NMI ? FRAME_NMI : 0));
	} catch (const LuaOutOfMemorySignal&) {
		// Failure to admit an exception vector cannot recursively trap.
		hardHalt();
		return nullptr;
	}
}

void CPU::clearHaltAfterAcceptedInterrupt() {
	m_runSignals &= ~(RunYield | RunWaitingInterrupt);
}

void CPU::blockMappedWrite(CallFrame& frame, uint32_t address) {
	frame.setPc(m_currentInstructionPc);
	m_runSignals = (m_runSignals & ~RunYield) | RunMemoryBlocked;
	m_memoryWriteBlockedAddress = address;
}

void CPU::resumeMemoryWrite(uint32_t address) {
	// A device-ready edge releases only the instruction stalled on that raw MMIO target.
	if ((m_runSignals & RunMemoryBlocked) != 0u && m_memoryWriteBlockedAddress == address) {
		m_runSignals &= ~RunMemoryBlocked;
	}
}

#include "machine/cpu/cpu_calls.inl"
#include "machine/cpu/cpu_memory.inl"
#include "machine/cpu/cpu_control.inl"
#include "machine/cpu/cpu_comparison.inl"

inline CPU::GrantAdmission CPU::admitGrant(const Thread& thread, int remainingCycles) {
	// A thread without a frame has nothing to run: its first frame returned.
	if (!thread.currentFrame) return GrantAdmission::Halted;
	constexpr u32 stops = RunHardHalted | RunMemoryBlocked | RunReturned | RunWaitingInterrupt;
	if ((m_runSignals & stops) != 0u) {
		// A completion frame returned to this frame. A caller that is halted or
		// blocked reports that instead.
		const bool returned = (m_runSignals & stops) == RunReturned;
		m_runSignals &= ~RunReturned;
		return returned ? GrantAdmission::Returned : GrantAdmission::Halted;
	}
	if ((m_runSignals & RunYield) != 0u) return GrantAdmission::RequestedYield;
	if (remainingCycles <= 0) return GrantAdmission::Yielded;
	// lj_trace_exit drives the atomic phase with a published stack, completes
	// it in one lj_gc_step and resumes the mutator. Finish the remark here, at
	// zero guest cost, and continue the same grant.
	m_heap.finishFinalMark();
	return GrantAdmission::Admitted;
}

// Keep the cold frame/history writes out of each opcode's boundary path.
// Pass the resident state by value: ordinary dispatch need not spill it for a callee.
// The frontier is the PC pair only: the loop keeps no register extent, because
// ThreadField::Multres is MULTRES (call_state.h), written by open producers inside
// helpers, never by the loop's register stores.
BMSX_NOINLINE void CPU::publishScalarFrontier(CallFrame& frame, u32 pc, u32 nextPc, int budget) {
	instructionBudgetRemaining = budget;
	m_currentInstructionPc = pc;
	lastPc = pc;
	frame.setPc(nextPc);
}

// Instruction observation executes each guest word as itself: no fused pair
// or native tier, but a pending preparation or an observation point.
inline u8 CPU::singleStepOp(const PreparedCode& code, u32 index, u8 op) {
	return op == dispatchByte(DispatchOp::Observe) || op == dispatchByte(DispatchOp::Refresh) ? op : instructionOp(code.base[index]);
}

// ============================================================================
// The scalar dispatch loop: performance contract (read before editing)
// ============================================================================
//
// This loop is shaped after LuaJIT's ARM interpreter (third_party/luajit/src/
// vm_arm.dasc: fixed registers PC/BASE/KBASE/DISPATCH, macro ins_NEXT1..3) and
// its mode switching (lj_dispatch.c: lj_dispatch_update, ->vm_inshook). Every
// rule below was measured on a Cortex-A7 (QEMU instruction counts, Thumb-2
// Release build, interpreter only) and each one removed a measurable share of
// the host instructions spent per guest instruction. The guest-visible
// semantics (issue tariffs, lastPc, frame PC/Top, faults, observers, grant
// exits) are unchanged by all of them; tests/cpp/cpu_exact_grant_test.cpp
// sweeps every grant size and checks the published frontier exactly.
//
// The hot path of an ordinary handler is:
//     label:  budget -= <constant tariff>          (DISPATCH_CHARGE)
//             <operate on registers, admitted stores>
//             if (budget > 0) goto dispatch_word   (DISPATCH_NEXT)
//     dispatch_word:
//             word = *ip++; goto *row[op(word)]    (LuaJIT ins_NEXT)
// Nothing else may run per instruction. In particular, DO NOT add back:
//
//  1. Per-instruction PC bookkeeping. There is no `pc`, `nextPc`, `previousPc`
//     or word index updated on each dispatch. `ip` points at the word after
//     the issuing one, as LuaJIT's PC does; guest PCs are derived from it only
//     where they are published (PC_OF, CURRENT_PC, PREDECESSOR_PC). The old
//     shuffle cost five stack spills per instruction on Thumb-2.
//
//  2. A per-instruction store of the previously issued PC. lastPc stays exact
//     through branch tracking: a control transfer (TRANSFER_WORDS) records the
//     issuing word in m_runSource and the first word of the new straight-line
//     run in m_runStart (members, so they take no register; see cpu.h).
//     Within a run, the predecessor of word w is w - 1; at the start of a run
//     it is m_runSource, or lastPc after ENTER_PUBLISHED_PC. Every path
//     that changes ip other than ++ must go through TRANSFER_WORDS or
//     ENTER_PUBLISHED_PC, or published lastPc values become wrong.
//
//  3. A per-instruction flag test for leaving the loop (the old
//     `canReuseFrame`). An exit request (observer, pending final GC mark)
//     selects an exit dispatch row instead, exactly as lj_dispatch_update fills
//     the dynamic table with vm_inshook. DISPATCH_NEXT tests only the grant.
//     Only switch builds (no computed goto, i.e. non-GNU compilers) keep a
//     flag, because a switch has no row to swap.
//
//  4. A table lookup of the issue tariff at dispatch. Each handler label
//     subtracts its own constexpr BC_CYCLES entry (DISPATCH_CHARGE), so the
//     charge is an immediate.
//
//  5. A rewind-history test on each register store. The thread's whole window
//     is recorded once per history epoch (Thread::recordWindowWrites, at fetch
//     and at every RESUME), and fast stores use the admitted ValueSpan stores
//     (STORE_REGISTER / STORE_PRIMITIVE / SET_REGISTER_FAST). The native tier
//     uses the same contract.
//
//  6. Byte or memcpy stores into registers on the hot path. A char-typed store
//     may modify any object, which forces GCC to reload the grant
//     (instructionBudgetRemaining) and the register-plane pointers after every
//     register write. Admitted stores go through AdmittedWord/AdmittedTag
//     (value_slots.h), whose type-based aliasing lets the compiler keep them.
//
//  7. A live register extent ("register top") maintained on stores. The loop
//     has no registerTop: ThreadField::Multres is LuaJIT's MULTRES, written only by
//     open producers (CALL/VARARG/RET into an open receiver) inside helpers
//     and read only by the open consumer that follows. The GC scans the
//     running frame up to its capacity, as LuaJIT scans to framesize
//     (lj_gc.c gc_traverse_frames), and clears everything above in the atomic
//     phase, so every slot always holds a live value or nil. The old
//     max-tracking cost a compare and select on every register write.
//
//  8. The grant in memory. The scalar loop charges a loop-local `budget`
//     (CHARGE_BUDGET/BUDGET), which on ARM lives in a callee-saved register
//     (fp): a charge is one subtract, and no store (rule 6 or not) can alias
//     it. On x86-64 GCC spills it (one memory RMW, as the member was). The member
//     instructionBudgetRemaining is its published copy, with the same
//     discipline as the frame PC: publishScalarFrontier stores it, fetch and
//     RESUME load it. Every path that lets a helper read or debit the grant
//     (builtins, metamethods, CALL/RET, STWORDS, native entry, faults)
//     publishes first, so the member is current exactly while the loop holds
//     no frontier. The instrumented loop charges the member directly.
//     Rejected earlier on Thumb-2 (the eight callee-saved registers were taken,
//     the local spilled); kept since the loop is ARM code (CMakeLists.txt):
//     Cortex-A7 actor_update_calls 7.31 -> 7.24 s, field_loop 2.78 -> 2.73 s
//     (3 interleaved runs each, identical). It replaced the per-handler
//     `charged` copy and DISPATCH_NEXT_CHARGED.
//
// Measured and rejected: dropping the `word` local and letting handlers
// re-read their word as ip[-1] (LuaJIT keeps INS in a register instead, and
// Thumb-2 has none to spare). It removes the `word` spill store per dispatch,
// but GCC then spilled ip itself: every fetch became a stack load plus store
// of ip, and every handler a stack load of ip plus a load of ip[-1].
// scalar_loop went 143,163 -> 153,924 host instructions, with more stores.
//
// Host instructions for one measured call, against the format before the
// LuaJIT-style cutover (guest cycles and checksums identical throughout):
//                        before     rules 1-6   + rule 7    + rule 8
//     scalar_loop        259,076    160,114     147,776     143,163  (-45%)
//     field_loop         987,452    727,688     689,754     682,069  (-31%)
//     actor_update_calls 28.08 M    24.34 M     23.18 M     23.14 M  (-18%)
// ============================================================================
template <bool Instrumented>
BMSX_DISPATCH_LOOP RunResult CPU::runLoop(int instructionBudget) {
	instructionBudgetRemaining = instructionBudget;
	BMSX_TRACE_ONLY(NativeTraceGrant traceGrant(m_traceObserver, instructionBudgetRemaining);)
	Thread& thread = *m_activeThread;
	ExecutionHookBinding hookBinding;
	if constexpr (Instrumented) {
		hookBinding = m_executionHookBinding;
	}
	CallFrame* frame = nullptr;
	Blua32ExecutionImage* image = nullptr;
	PreparedCode* code = nullptr;
	// As LuaJIT's PC (vm_arm.dasc ins_NEXT2: `ldr INS, [PC], #4`): the word
	// AFTER the issuing instruction. While a handler runs, ip - 1 is its own
	// word, so CURRENT_PC/WORD_INDEX are derived from ip, never stored. Keep
	// this the only per-instruction state: dispatch_word is `word = *ip++`,
	// which compiles to one post-indexed load on ARM. Rule 1 above.
	const u32* ip = nullptr;
	// Branch tracking for an exact lastPc (rule 2 above) lives in
	// m_runStart/m_runSource (cpu.h). Only TRANSFER_WORDS and
	// ENTER_PUBLISHED_PC write them; both are off the per-instruction path.
	u32 word = 0;
	u8 op = 0;
	// The grant of the scalar loop (rule 8). LuaJIT's interpreter has no
	// per-instruction grant (count hooks swap the dispatch table instead,
	// lj_dispatch.c lj_dispatch_update); the BMSX grant is a guest tariff, so
	// its cheapest form is a register. The member is the published copy:
	// publishScalarFrontier stores it, fetch and RESUME load it.
	[[maybe_unused]] int budget = 0;
// Never through a pointer or reference: an address-taken local stays in memory.
#define BUDGET (Instrumented ? instructionBudgetRemaining : budget)
#define CHARGE_BUDGET(cycles) do { \
	if constexpr (Instrumented) instructionBudgetRemaining -= (cycles); \
	else budget -= (cycles); \
} while (0)
	CallFrame* scalarFrame = nullptr;
	// The word an inline call or return continues at (dispatch_enter_window).
	[[maybe_unused]] u32 enteredIndex = 0;
	// LuaJIT's BASE (vm_arm.dasc keeps it in a fixed register, and handlers
	// address slots off it, never through the frame): the executing frame's
	// register planes as loop locals. Loaded wherever ip is re-derived
	// (ENTER_PUBLISHED_PC: fetch, RESUME, frame continuation), which is also
	// the only place a helper's stack move becomes visible to the loop, so a
	// handler never reloads the planes through frame. The instrumented loop
	// does not RESUME after its helpers and keeps reading the frame.
	[[maybe_unused]] ValueSpan regs;
#define REGS (Instrumented ? frame->registers : regs)
// Guest PC of a prepared word pointer. Cold: used only when publishing.
#define PC_OF(word) (code->firstPc + static_cast<u32>((word) - code->words.get()) * INSTRUCTION_BYTES)
// The guest PC issued immediately before `word`: the previous word inside a
// straight-line run, or the recorded transfer source at the start of a run.
// This is what makes lastPc exact although nothing stores it per instruction.
#define PREDECESSOR_PC(word) ((word) == m_runStart ? (m_runSource ? PC_OF(m_runSource) : lastPc) : PC_OF((word) - 1))
// The issuing instruction, valid until its handler transfers control (after
// TRANSFER_WORDS, ip names the target, not the successor).
#define CURRENT_PC PC_OF(ip - 1)
#define WORD_INDEX static_cast<u32>(ip - 1 - code->words.get())
	// Continue at a published frame PC. The run starts there, and lastPc (the
	// member) is by contract the instruction issued before it, so it becomes
	// the branch source. Used at fetch and by every RESUME: a helper may have
	// changed the frame PC (calls, faults, observers), so ip is re-derived.
#define ENTER_PUBLISHED_PC() do { \
	ip = code->words.get() + (frame->pc() - code->firstPc) / INSTRUCTION_BYTES; \
	if constexpr (!Instrumented) regs = frame->registers; \
	m_runStart = ip; \
	m_runSource = nullptr; \
} while (0)
	// Helpers, faults, observers and grant exits see a published frontier:
	// every instruction before ip was issued. Published lastPc is
	// PREDECESSOR_PC(ip) and the frame PC is ip's guest PC. Inside a handler
	// that is "this instruction issued, continue at its successor"; after
	// TRANSFER_WORDS it is "this instruction issued, continue at the target".
	// scalarFrame != nullptr means "the loop holds unpublished state" (the
	// frontier); it is set only at fetch and RESUME, and every
	// PUBLISH in a handler is followed by DISPATCH_CONTINUE or a RESUME.
#define PUBLISH_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		if (scalarFrame) { \
			publishScalarFrontier(*scalarFrame, PREDECESSOR_PC(ip), PC_OF(ip), budget); \
			scalarFrame = nullptr; \
		} \
	} \
} while (0)
	// The frontier BEFORE the fetched word: it has not been issued (native
	// entry, hot counters, a failed Refresh). lastPc is the predecessor of
	// ip - 1 and the frame PC is the fetched word's own PC.
#define PUBLISH_UNISSUED_FRONTIER() \
	publishScalarFrontier(*frame, PREDECESSOR_PC(ip - 1), CURRENT_PC, budget)
	// Take the frontier back after a helper published it. Re-derives ip and
	// the branch state from the frame (the helper may have moved the PC),
	// reloads Top, re-records the window for rewind history (the helper may
	// have moved the stack, which resets the thread's recorded epoch, or a
	// new history epoch may have started; admitted stores are only valid
	// after this, rule 5), and turns a pending final mark into an exit request
	// (rule 3) instead of testing it per instruction.
#define RESUME_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		ENTER_PUBLISHED_PC(); \
		budget = instructionBudgetRemaining; \
		scalarFrame = frame; \
		frame->thread->recordWindowWrites(m_memory.ramWriteWatches()); \
		if (m_heap.finalMarkPending()) REQUEST_SCALAR_EXIT(); \
	} \
} while (0)
#if defined(__GNUC__) && !defined(_MSC_VER)
#define BMSX_COMPUTED_DISPATCH 1
	// Rule 3: an exit request selects a dispatch row whose every entry leaves
	// the loop before the next word issues (lj_dispatch_update installs
	// lj_vm_inshook in every dynamic entry the same way). DISPATCH_NEXT
	// therefore tests only the grant, and no handler ever polls a flag.
	//   REQUEST_SCALAR_EXIT   leave before the next fetched word issues.
	//   ENTER_SCALAR_DISPATCH back to the ordinary row; only at fetch, i.e.
	//                         after the loop has left and re-entered.
	//   SCALAR_EXIT_REQUESTED cold test (frame rebind) whether a request is
	//                         pending.
	// Native builds keep the row in NativeTraceRecording (it also selects the
	// record row, LuaJIT's DISPMODE_REC); other computed-goto builds keep a
	// local row pointer. The row pointer is loaded on every dispatch anyway,
	// so selecting a row costs nothing per instruction.
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#define REQUEST_SCALAR_EXIT() m_nativeTrace.requestExit(true)
#define ENTER_SCALAR_DISPATCH() m_nativeTrace.requestExit(false)
#define SCALAR_EXIT_REQUESTED m_nativeTrace.exitRequested
	if constexpr (!Instrumented) {
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#define BC(name) &&op_##name,
#define OP(name) &&op_##name,
		static constinit const NativeTraceRecording::Dispatch targets[] = {
			{
#include "spec/blua32/bytecode_list.inl"
#include "machine/cpu/dispatch_op_list.inl"
			},
			[](const void* record) constexpr {
				NativeTraceRecording::Dispatch row{};
				row.fill(record);
				return row;
			}(&&dispatch_record),
			[](const void* exit) constexpr {
				NativeTraceRecording::Dispatch row{};
				row.fill(exit);
				return row;
			}(&&dispatch_exit)
		};
#undef OP
#undef BC
#pragma GCC diagnostic pop
		if (!m_nativeTrace.ordinary) m_nativeTrace.dispatch = m_nativeTrace.ordinary = targets;
	}
#else
	const void* const* ordinaryTargets = nullptr;
	const void* const* exitTargets = nullptr;
	if constexpr (!Instrumented) {
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#define BC(name) &&op_##name,
#define OP(name) &&op_##name,
		static constinit const std::array<const void*, DISPATCH_OP_COUNT> targets[] = {
			{
#include "spec/blua32/bytecode_list.inl"
#include "machine/cpu/dispatch_op_list.inl"
			},
			[](const void* exit) constexpr {
				std::array<const void*, DISPATCH_OP_COUNT> row{};
				row.fill(exit);
				return row;
			}(&&dispatch_exit)
		};
#undef OP
#undef BC
#pragma GCC diagnostic pop
		ordinaryTargets = targets[0].data();
		exitTargets = targets[1].data();
	}
	const void* const* scalarDispatch = ordinaryTargets;
#define REQUEST_SCALAR_EXIT() (scalarDispatch = exitTargets)
#define ENTER_SCALAR_DISPATCH() (scalarDispatch = ordinaryTargets)
#define SCALAR_EXIT_REQUESTED (scalarDispatch == exitTargets)
#endif
#define DISPATCH_CONTINUES() (BUDGET > 0)
#else
	// A switch has no row to select: the exit request is a flag.
	bool scalarExitRequested = false;
#define REQUEST_SCALAR_EXIT() (scalarExitRequested = true)
#define ENTER_SCALAR_DISPATCH() (scalarExitRequested = false)
#define SCALAR_EXIT_REQUESTED scalarExitRequested
#define DISPATCH_CONTINUES() (!scalarExitRequested && BUDGET > 0)
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	NativeCpuRunState nativeState(*this);
	const NativeBlock* nativeBlock = nullptr;
	BMSX_TRACE_ONLY(nativeState.state.traceGrant = &traceGrant;
		const auto traceScalarIssue = [&](u32 wordIndex, u8 dispatch) {
			if (dispatch == dispatchByte(DispatchOp::Refresh) || dispatch == dispatchByte(DispatchOp::Compiled)) return;
			const u8 bc = instructionOp(code->base[wordIndex]);
			const u32 pc = code->firstPc + wordIndex * INSTRUCTION_BYTES;
			const u8 context = (m_nativeTrace.phase == NativeTraceRecording::Recording ? ScalarRecording : 0)
				| (m_heap.finalMarkPending() ? ScalarAtomic : 0) | (Instrumented ? ScalarHook : 0)
				| (nativeState.replay && nativeState.replay->pc == pc ? ScalarRestart : 0);
			const bool entry = dispatch == dispatchByte(DispatchOp::HotLoop)
				|| (dispatch == dispatchByte(DispatchOp::HotCall) && frame->hotCallEntry);
			traceGrant.at(NativeTraceTier::Scalar, pc, bc, BUDGET, dispatch, context,
				entry, bc < BC_COUNT && nativeSourceOpcode(static_cast<u8>(BC_OPERATION[bc])));
		};)
#endif
	for (;;) {
		try {
			auto admission = admitGrant(thread, instructionBudgetRemaining);
			if (admission == GrantAdmission::Admitted && m_pendingMemory.kind != PendingMemoryKind::None) {
				resumePendingMemoryOperation();
				admission = admitGrant(thread, instructionBudgetRemaining);
			}
			switch (admission) {
				case GrantAdmission::Admitted: break;
				case GrantAdmission::Halted: return RunResult::Halted;
				case GrantAdmission::Returned: return RunResult::Returned;
				case GrantAdmission::RequestedYield:
					m_runSignals &= ~RunYield;
					return RunResult::Yielded;
				case GrantAdmission::Yielded: return RunResult::Yielded;
			}
			frame = thread.currentFrame;
			image = frame->executionImage;
			if (image && image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);

			if constexpr (Instrumented) {
				if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
					enterPendingInterrupt();
					continue;
				}
				if ((m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
					&& m_irqController.hasAssertedMaskableInterruptLine()) {
					CallFrame* interruptedFrame = thread.currentFrame;
					if ((hookBinding.preMaskableInterruptDomainMask
						& executionDomainBit(m_activeExecutionDomainId)) != 0u
						&& hookBinding.hook(
							hookBinding.context,
							m_activeExecutionDomainId,
							interruptedFrame->pc()
						)) {
						return RunResult::ExecutionStopped;
					}
					enterPendingInterrupt();
					continue;
				}
			} else {
				if ((m_runSignals & RunNonMaskableInterrupt) != 0u
					|| ((m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
						&& m_irqController.hasAssertedMaskableInterruptLine())) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					nativeState.replay.reset();
					nativeState.resumeTracePc.reset();
					nativeState.hotGuard = {};
#endif
					enterPendingInterrupt();
					continue;
				}
			}

dispatch_fetch: {
			const u32 pc = frame->pc();
			if constexpr (Instrumented) {
				if ((hookBinding.domainMask & executionDomainBit(m_activeExecutionDomainId)) != 0u
					&& hookBinding.hook(hookBinding.context, m_activeExecutionDomainId, pc)) {
					return RunResult::ExecutionStopped;
				}
			}
			if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
				continue;
			}
			if (!image) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				continue;
			}
			code = frame->code ? frame->code : &codeForFrame(*frame);
			ENTER_PUBLISHED_PC();
			if constexpr (!Instrumented) {
				budget = instructionBudgetRemaining;
				scalarFrame = frame;
				// Rule 5: record this thread's whole window for rewind history
				// once per epoch, so the handlers' register stores need no
				// history test. This is a cheap epoch compare when nothing
				// changed. It stays valid until a helper runs: helpers that can
				// move the stack (resetting Thread::recordedWriteEpoch) or start
				// a history epoch return through RESUME, which records again.
				frame->thread->recordWindowWrites(m_memory.ramWriteWatches());
				ENTER_SCALAR_DISPATCH();
			}
			m_lastExecutionDomainId = image->executionDomainId;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if constexpr (!Instrumented) {
				if (nativeState.resumeTracePc) {
					const u32 target = *std::exchange(nativeState.resumeTracePc, {});
					auto origin = std::exchange(nativeState.hotGuard, {});
					if (target == pc && origin.parent->m_cache && m_nativeTrace.phase == NativeTraceRecording::Idle)
						startNativeRecording(*frame, pc, nativeState.cartridgeSlot, std::move(origin), {});
				}
			}
#endif
			}

// Reached only from scalar handlers; the instrumented instantiation has none.
dispatch_word: __attribute__((unused));
			// LuaJIT ins_NEXT: one post-indexed load, then the row jump in
			// dispatch_select. Control stays inside the function: every word
			// was verified when it was prepared (lj_parse.c guarantees, not
			// run-time checks), so there is no bounds test here. Keep this
			// block exactly this small in scalar mode; instrumented mode is
			// allowed to publish per instruction because hooks require it.
			word = *ip++;
			op = instructionOp(word);
			if constexpr (Instrumented) {
				op = singleStepOp(*code, WORD_INDEX, op);
				m_currentInstructionPc = lastPc = CURRENT_PC;
				frame->setPc(PC_OF(ip));
			}

#define FRAME (*frame)
#define IMAGE (*image)
#define CODE (*code)
#define REG(index) REGS.get(static_cast<size_t>(index))
// Rules 5 and 6: register stores of the scalar loop are admitted stores. They
// skip the rewind-history test (the window was recorded for this epoch by
// Thread::recordWindowWrites at fetch/RESUME) and they store through
// AdmittedWord/AdmittedTag, so GCC may keep instructionBudgetRemaining and the
// register-plane pointers in registers across them. Do not replace them with
// frame->registers.set() on a hot path: set() tests the history mode and uses
// memcpy/byte stores, which alias everything. An instrumented run records each
// store instead (it never takes the admitted path).
// Stores made inside helpers (calls, tables, numeric for, ...) still use set();
// that is correct, only slower.
#define STORE_REGISTER(index, valueExpr) do { \
	if constexpr (Instrumented) frame->registers.set(static_cast<size_t>(index), (valueExpr)); \
	else regs.setAdmitted(static_cast<size_t>(index), (valueExpr)); \
} while (0)
#define STORE_PRIMITIVE(index, tag) do { \
	if constexpr (Instrumented) frame->registers.setPrimitive(static_cast<size_t>(index), (tag)); \
	else regs.setPrimitiveAdmitted(static_cast<size_t>(index), (tag)); \
} while (0)
// No register extent is tracked per store (rule 7): ThreadField::Multres is MULTRES.
#define SET_REGISTER_FAST(index, valueExpr) STORE_REGISTER(index, valueExpr)
// Rule 2: every taken transfer must go through here. It records the issuing
// PC as the predecessor of the new straight-line run, which is what keeps the
// published lastPc exact without a per-instruction store. J counts words from
// the successor (lj_bc.h), which ip already names, so the target is ip + J.
// Do not assign ip anywhere else in a handler.
#define TRANSFER_WORDS(words) do { \
	m_runSource = ip - 1; \
	ip += (words); \
	m_runStart = ip; \
	if constexpr (Instrumented) FRAME.setPc(PC_OF(ip)); \
} while (0)
#define DISPATCH_JUMP() TRANSFER_WORDS(instructionJ(word))
// The successor of a skipping instruction exists: the word was verified.
#define DISPATCH_SKIP_NEXT() do { \
	TRANSFER_WORDS(1); \
	DISPATCH_NEXT(); \
} while (0)
#define DISPATCH_CONTINUE() do { goto dispatch_continue; } while (0)
// Rules 3 and 4: the only per-instruction test is the grant. An exit request
// is a dispatch-row swap (dispatch_exit), never a flag tested here (except in
// switch builds, which have no row; see DISPATCH_CONTINUES).
#define DISPATCH_NEXT() do { \
	if constexpr (!Instrumented) { \
		if (DISPATCH_CONTINUES()) goto dispatch_word; \
		PUBLISH_SCALAR_FRONTIER(); \
	} \
	goto dispatch_continue; \
} while (0)
#define DISPATCH_BLOCKED() do { return RunResult::Halted; } while (0)
// Rule 4: the issue tariff is a constant of the handler (an immediate), not a
// table lookup by opcode at dispatch. It is charged at the handler label,
// before the handler's work, so helpers and faults see the charged grant.
#define DISPATCH_CHARGE(name) CHARGE_BUDGET(BC_CYCLES[static_cast<size_t>(Bc::name)])
#define DISPATCH_REBIND_FRAME() do { \
	goto dispatch_rebind_frame; \
} while (0)

dispatch_select:
			// The dynamic row, LuaJIT's GG->dispatch[0..GG_LEN_SDISP): the
			// ordinary row, the record row (native trace recording) or the exit
			// row. A mode change replaces the row pointer; handlers never test
			// a mode. dispatch_op re-dispatches through the static ordinary row
			// (LuaJIT's GG_DISP2STATIC), which a record or observe step uses to
			// execute the word itself.
#if defined(BMSX_COMPUTED_DISPATCH)
			if constexpr (!Instrumented) {
				BMSX_TRACE_ONLY(traceScalarIssue(WORD_INDEX, op);)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				goto *(*m_nativeTrace.dispatch)[op];
#else
				goto *scalarDispatch[op];
#endif
#pragma GCC diagnostic pop
			}
#elif defined(BMSX_ENABLE_NATIVE_BLOCKS)
			if constexpr (!Instrumented) {
				if (m_nativeTrace.phase == NativeTraceRecording::Recording) goto dispatch_record;
			}
#endif
dispatch_op:
			BMSX_TRACE_ONLY(traceScalarIssue(WORD_INDEX, op);)
			// A plain if, not if constexpr: the row jumps (dispatch_select)
			// enter the handler labels below, and C++ forbids jumping into a
			// constexpr-if branch. The copy without an entry is dropped.
			if (Instrumented) {
#define DISPATCH_OP() goto dispatch_op
#define DISPATCH_LABEL(name) case static_cast<u8>(Bc::name): DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) case dispatchByte(DispatchOp::name):
				switch (op) {
#include "machine/cpu/cpu_dispatch.inl"
				}
#undef DISPATCH_INTERNAL
#undef DISPATCH_LABEL
			} else {
#if defined(BMSX_COMPUTED_DISPATCH)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				goto *(*m_nativeTrace.ordinary)[op];
#else
				goto *ordinaryTargets[op];
#endif
#pragma GCC diagnostic pop
				// The instrumented instantiation keeps these labels without entries.
#define DISPATCH_LABEL(name) op_##name: __attribute__((unused)); DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) op_##name: __attribute__((unused));
				{
#else
#define DISPATCH_LABEL(name) case static_cast<u8>(Bc::name): DISPATCH_CHARGE(name);
#define DISPATCH_INTERNAL(name) case dispatchByte(DispatchOp::name):
				switch (op) {
#endif
#include "machine/cpu/cpu_dispatch.inl"
#undef DISPATCH_INTERNAL
#undef DISPATCH_LABEL
				}
			}
#undef DISPATCH_OP
			goto dispatch_continue;

#if defined(BMSX_COMPUTED_DISPATCH)
dispatch_exit: __attribute__((unused));
			// Every entry of the exit row lands here, before its word, as
			// ->vm_inshook runs before the hooked instruction. The word was
			// fetched (ip advanced) but not issued and not charged (charges are
			// at handler labels), so step ip back and publish the frontier in
			// front of it: lastPc = PREDECESSOR_PC(ip) also holds when that word
			// starts a run (ip == m_runStart). The outer loop then re-enters
			// at dispatch_fetch, which restores the ordinary row.
			if constexpr (!Instrumented) {
				--ip;
				PUBLISH_SCALAR_FRONTIER();
			}
			goto dispatch_continue;
#endif

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
dispatch_record: __attribute__((unused));
			if constexpr (!Instrumented) {
				if (op != dispatchByte(DispatchOp::Refresh)) op = recordNativeInstruction(*frame, *code, CURRENT_PC, op);
			}
			goto dispatch_op;

dispatch_native_block: {
				BMSX_TRACE_ONLY(traceGrant.at(NativeTraceTier::Native, CURRENT_PC, 0, instructionBudgetRemaining); nativeState.witness = {};)
				PUBLISH_UNISSUED_FRONTIER();
				scalarFrame = nullptr;
				nativeState.enterFrame(*frame, instructionBudgetRemaining);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				const int nativeStartBudget = nativeState.state.remainingCycles;
#endif
				if (const auto* busExit = nativeBlock->execute(nativeState)) dispatchNativeExit(&nativeState, busExit);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				m_diagnosticExecutionProfile.nativeOriginCycles += static_cast<i64>(nativeStartBudget) - instructionBudgetRemaining;
				const auto& counts = nativeState.state.diagnosticOpcodes;
				auto& total = m_diagnosticExecutionProfile.nativeOpcodes;
				total.newt += counts.newt;
				total.call += counts.call;
				total.setfield += counts.setfield;
				total.concat += counts.concat;
				total.concatn += counts.concatn;
#endif
				BMSX_TRACE_ONLY(traceGrant.at(NativeTraceTier::Frontier, 0, 0, instructionBudgetRemaining);
					if (m_traceObserver) m_traceObserver->stopped(nativeState.witness);)
				if (nativeState.error) std::rethrow_exception(std::exchange(nativeState.error, {}));
				if (allocationParked()) return RunResult::ParkedAllocation;
				DISPATCH_CONTINUE();
			}
#endif

dispatch_enter_window: __attribute__((unused));
			// Continue in another window of this thread (CPU::enterLuaCall,
			// leaveLuaCall), at word enteredIndex of the running view's code.
			// The issuing CALL or RET becomes lastPc, as a published frontier
			// would have made it, and the run starts at the entered word. The
			// frontier stays unpublished and the grant in its register. One
			// shared block, for the reason given below.
			if constexpr (!Instrumented) {
				lastPc = CURRENT_PC;
				code = frame->code;
				ip = code->words.get() + enteredIndex;
				regs = frame->registers;
				m_runStart = ip;
				m_runSource = nullptr;
				DISPATCH_NEXT();
			}

dispatch_rebind_frame:
			if constexpr (Instrumented) goto dispatch_continue;
			// After a Lua-to-Lua call or return the next word is the callee's
			// first (or the caller's successor) word, dispatched here: LuaJIT's
			// ins_call ends in `ldr INS, [PC], #4` into the callee's BC_FUNCF
			// and BC_RET's ins_next continues the caller, without a return to
			// the outer loop (vm_arm.dasc). The callee's entry work (hot
			// counting, native entry) is its first word's dispatch op, as in
			// BC_FUNCF. The helper published the frontier, so RESUME re-derives
			// ip, the grant, history and the final-mark exit; the grant test
			// and the exit row are DISPATCH_NEXT's. One shared block, not a
			// copy per handler: assigning frame/code in CALL and RET made
			// GCC 10 move frame out of its register in every handler. Only a
			// domain change, a frame without bound code or the HALT latch take
			// the full checks below. No boundary is tested here: a boundary
			// frame's return is the special return's, which does not rebind
			// (LuaJIT's BC_RET tests the link type only, vm_arm.dasc).
			{
				CallFrame* const entered = thread.currentFrame;
				if (entered->executionImage == image && entered->code) {
					frame = entered;
					code = entered->code;
					RESUME_SCALAR_FRONTIER();
					DISPATCH_NEXT();
				}
			}
			if (!SCALAR_EXIT_REQUESTED && instructionBudgetRemaining > 0 && !m_heap.finalMarkPending()) {
				frame = thread.currentFrame;
				image = frame->executionImage;
				if (!image) goto dispatch_continue;
				if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);
				goto dispatch_fetch;
			}
			goto dispatch_continue;

dispatch_continue:
#undef DISPATCH_BLOCKED
#undef DISPATCH_CONTINUES
#undef SCALAR_EXIT_REQUESTED
#undef ENTER_SCALAR_DISPATCH
#undef REQUEST_SCALAR_EXIT
#undef DISPATCH_CHARGE
#undef DISPATCH_REBIND_FRAME
#undef DISPATCH_NEXT
#undef DISPATCH_CONTINUE
#undef DISPATCH_SKIP_NEXT
#undef DISPATCH_JUMP
#undef TRANSFER_WORDS
#undef SET_REGISTER_FAST
#undef STORE_PRIMITIVE
#undef STORE_REGISTER
#undef REG
#undef REGS
#undef CODE
#undef IMAGE
#undef FRAME
			continue;
		} catch (const LuaOutOfMemorySignal&) {
			PUBLISH_SCALAR_FRONTIER();
			deliverLuaFault(LUA_FAULT_REASON_OUT_OF_MEMORY, m_luaFaultErrorValues[LUA_FAULT_REASON_OUT_OF_MEMORY]);
		} catch (const LuaThrownValueError& error) {
			PUBLISH_SCALAR_FRONTIER();
			deliverLuaFault(LUA_FAULT_REASON_EXPLICIT_ERROR, error.value);
		} catch (const LuaExecutionError& error) {
			PUBLISH_SCALAR_FRONTIER();
			deliverLuaFault(error.reason, m_luaFaultErrorValues[error.reason]);
		} catch (...) {
			PUBLISH_SCALAR_FRONTIER();
			throw;
		}
	}
}

#undef RESUME_SCALAR_FRONTIER
#undef PUBLISH_UNISSUED_FRONTIER
#undef PUBLISH_SCALAR_FRONTIER
#undef ENTER_PUBLISHED_PC
#undef WORD_INDEX
#undef CURRENT_PC
#undef PREDECESSOR_PC
#undef PC_OF
#undef BMSX_COMPUTED_DISPATCH
#undef CHARGE_BUDGET
#undef BUDGET

RunResult CPU::run(int instructionBudget, CpuRunKind kind) {
	if (allocationParked()) {
		instructionBudgetRemaining = instructionBudget;
		return RunResult::ParkedAllocation;
	}
	m_runKind = kind;
	ScopeExit endGrant([this] { m_runKind = CpuRunKind::Idle; });
	if (m_unpublishedRomMask != 0u)
		throw BMSX_RUNTIME_ERROR("Installed ROM must be published before CPU execution.");
	for (;;) {
		const RunResult result = m_runEntry(*this, instructionBudget);
		if ((m_runSignals & RunThreadSwitch) == 0u) return result;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
		m_runSignals &= ~(RunThreadSwitch | RunYield);
		instructionBudget = instructionBudgetRemaining;
		if (instructionBudget <= 0) return RunResult::Yielded;
	}
}

RunResult CPU::runNormal(CPU& cpu, int instructionBudget) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	cpu.synchronizeNativeHistoryWrites();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	cpu.publishNativeCompilation();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (cpu.m_nativeTrace.phase == NativeTraceRecording::Ready) cpu.submitNativeRecording();
#endif
	return cpu.runLoop<false>(instructionBudget);
}

RunResult CPU::runInstrumented(CPU& cpu, int instructionBudget) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (cpu.m_nativeTrace.phase == NativeTraceRecording::Recording) cpu.m_nativeTrace.cancel();
#endif
	return cpu.runLoop<true>(instructionBudget);
}

void CPU::setInstructionObserver(InstructionObserverBinding binding) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	m_nativeTrace.cancel();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	m_instructionObserver = std::move(binding);
	// Predecessors may have fused across a newly observed PC.
	for (auto& image : m_executionImagesByDomain) if (image) refreshAllCode(*image);
}

void CPU::setExecutionHook(ExecutionHookBinding binding) {
	m_executionHookBinding = binding;
	m_runEntry = binding.hook == nullptr
		? &CPU::runNormal
		: &CPU::runInstrumented;
}

// A depth names its frames by index: the frame below the first discarded one survives.
void CPU::unwindToDepth(int targetDepth) {
	unwindToBase(targetDepth > 0 ? activeFrame(targetDepth - 1).base : 0u);
}

// Discard every frame above the one with this base (0: every frame), and the protected
// records they issued.
void CPU::unwindToBase(u32 base) {
	Thread& thread = *m_activeThread;
	// The lowest frame to discard, found from the running frame down.
	FrameCursor first{};
	int count = 0;
	if (thread.currentFrame) {
		for (FrameCursor frame = ThreadRecord::runningFrame(m_memory, thread.address); frame.base > base; frame.toCaller()) {
			first = frame; ++count;
		}
	}
	if (count > 0) {
		abortStalledMemoryWrite();
		// Leaving a detached activation puts back the MULTRES it interrupted.
		restoreEntryMultres(first.linkSlot());
		thread.closeUpvalues(first.base);
		// Only the surviving frame resumes: the discarded ones need no position or registers.
		// Its view comes from the link of the lowest discarded frame.
		FrameCursor survivor = first;
		survivor.toCaller();
		if (survivor.base == 0u) thread.releaseHandover();
		else {
			const Value* slot = first.linkSlot();
			const bool detached = (valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED;
			const u32 closure = survivor.closure();
			thread.setPc(closureCodeAddress(closure) + frameLinkIndex(*slot) * INSTRUCTION_BYTES);
			size_t extent = closureRegisterCapacity(closure);
			if (detached) extent = std::max(extent, static_cast<size_t>(survivor.end - survivor.base));
			thread.bindHandover(static_cast<i32>(survivor.base), extent, executionImageForDomain(ClosureRecord::domain(m_memory, closure)));
		}
		thread.discardFrames(static_cast<u32>(count));
		resumeFrameBank();
	}
	u32 depth = thread.protectedDepth();
	while (depth > 0 && thread.protectedWord(depth - 1, ProtectedField::Caller) > thread.base()) --depth;
	thread.setProtectedDepth(depth);
}

void CPU::collectHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	m_heap.collect(root0, root1, root2, growingThread);
}

size_t CPU::stepHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	return m_heap.step(root0, root1, root2, growingThread);
}

// A frame of the active thread by index, read from the stack as any other
// thread's (ThreadRecord::frameAt): observers run on published state.
FrameCursor CPU::activeFrame(int frameIndex) const {
	return ThreadRecord::frameAt(m_memory, m_activeThread->address, static_cast<u32>(frameIndex), static_cast<u32>(m_activeThread->frameDepth()));
}

ExecutionDomainId CPU::readFrameExecutionDomain(int frameIndex) const {
	return ClosureRecord::domain(m_memory, activeFrame(frameIndex).closure());
}

ExecutionDomainId CPU::readLastExecutionDomain() const {
	return m_lastExecutionDomainId;
}

u32 CPU::readCurrentInstructionPc() const {
	return m_currentInstructionPc;
}

u32 CPU::readFrameFunctionAddress(int frameIndex) const {
	return ClosureRecord::prototype(m_memory, activeFrame(frameIndex).closure());
}

// The first word of a closure's function: its latched entry, or the published
// ROM record of its domain. 0 when that record is no longer published.
u32 CPU::closureCodeAddress(u32 closure) const {
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	if (binding.latched()) return ClosureRecord::readLatchedEntry(m_memory, closure).codeAddress;
	const auto& image = m_executionImagesByDomain[static_cast<size_t>(binding.domain() + 1)];
	const auto* version = image ? image->romFunctions.find(m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS)) : nullptr;
	return version ? version->entry.codeAddress : 0u;
}

// The registers a closure's function runs in (FunctionEntry::registerCapacity),
// without preparing its code; 0 for a function no image publishes any more.
u32 CPU::closureRegisterCapacity(u32 closure) const {
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	if (binding.latched()) return ClosureRecord::readLatchedEntry(m_memory, closure).registerCapacity();
	const auto& image = m_executionImagesByDomain[static_cast<size_t>(binding.domain() + 1)];
	const auto* version = image ? image->romFunctions.find(m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS)) : nullptr;
	return version ? version->entry.registerCapacity() : 0u;
}

// A frame's position. The running frame publishes it in its thread; a
// suspended frame resumes at the link of the activation above it, a word
// index inside its own function (LuaJIT reads a caller's PC from the callee's
// frame slot, lj_frame.h frame_pc).
u32 CPU::readThreadFramePc(u32 thread, u32 index) const {
	const u32 depth = ThreadRecord::frameCount(m_memory, thread);
	if (index + 1u == depth) return ThreadRecord::read(m_memory, thread, ThreadField::Pc);
	FrameCursor frame = ThreadRecord::frameAt(m_memory, thread, index + 1u, depth);
	const u32 resume = frame.callerResumeIndex();
	frame.toCaller();
	return closureCodeAddress(frame.closure()) + resume * INSTRUCTION_BYTES;
}

// A leaving frame first hands the thread's position back to its caller, from
// its link, before any result is placed (LuaJIT's BC_RET loads PC from the
// frame slot before it copies results, vm_arm.dasc): an ordinary CALL's first
// result lands on the frame slot itself, and a predicate result skips an
// instruction of the caller.
// The caller's registers are set here as well, because no control word
// stores them. LuaJIT's caller resumes with base + framesize (curr_topL,
// lj_obj.h): open values above that were consumed by the CALL. A detached
// activation interrupted its caller at any instruction, possibly between an
// open producer and its consumer, so it was placed above the caller's whole
// extent and hands exactly that back; a function retargeted meanwhile
// (writeFrameExecution) still gets its registers.
CallFrame* CPU::publishCaller(CallFrame& frame, Value link) {
	Thread& thread = *frame.thread;
	// The caller's base, as FrameCursor::toCaller reads it (LuaJIT frame_prevl
	// and frame_prevd, lj_frame.h).
	const Value* slot = frame.linkSlot();
	const bool detached = (valueHeader(link) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED;
	const i32 linkIndex = static_cast<i32>(slot - thread.stack.slots());
	const i32 base = detached ? static_cast<i32>(valuePayload(slot[-FrameControlSlot::CallerBase]))
		: linkIndex - static_cast<i32>(frameLinkRegister(link));
	// A thread's first frame: nothing to hand over to.
	if (base == 0) { thread.releaseHandover(); return nullptr; }
	const u32 closure = valuePayload(thread.stack.slots()[base - 1]);
	thread.setPc(closureCodeAddress(closure) + frameLinkIndex(link) * INSTRUCTION_BYTES);
	size_t extent = closureRegisterCapacity(closure);
	if (detached) extent = std::max(extent, static_cast<size_t>(linkIndex - static_cast<i32>(FRAME_DETACHED_SLOTS) - base));
	return &thread.bindHandover(base, extent, executionImageForDomain(ClosureRecord::domain(m_memory, closure)));
}

// Leave the running frame without results.
void CPU::leaveFrame(Thread& thread) {
	CallFrame& frame = *thread.currentFrame;
	publishCaller(frame, *frame.linkSlot());
	thread.leaveFrame();
}

u32 CPU::readFramePc(int frameIndex) const {
	return readThreadFramePc(m_activeThread->address, static_cast<u32>(frameIndex));
}

u32 CPU::readFrameCallSitePc(int childFrameIndex) const {
	FrameCursor frame = activeFrame(childFrameIndex);
	const bool exception = (frame.flags() & FRAME_EXCEPTION) != 0u;
	const u32 resume = frame.callerResumeIndex();
	frame.toCaller();
	const u32 callerPc = closureCodeAddress(frame.closure()) + resume * INSTRUCTION_BYTES;
	return exception ? callerPc : callerPc - INSTRUCTION_BYTES;
}

bool CPU::completionCallPending() const {
	const u32 thread = m_completionThreadAddress;
	u32 kinds = 0u;
	ThreadRecord::forEachFrame(m_memory, thread, [&](const FrameCursor& frame) { kinds |= frame.flags(); });
	return (kinds & FRAME_COMPLETION) != 0u;
}

bool CPU::readFrameReturnsToCompletionLatch(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_COMPLETION) != 0u;
}

void CPU::abortCompletionCall(int frameIndex) {
	unwindToDepth(frameIndex);
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
}

auto CPU::readCompletionValues() const -> ConstValueSpan {
	return m_completionValues.view().subspan(0, m_completionValueCount);
}

bool CPU::isExceptionFrame(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_EXCEPTION) != 0u;
}

// Frame depth reached after all currently active exception roots return.
int CPU::readExceptionReturnFrameDepth() const {
	// The walk runs from the running frame down: the last hit is the lowest root.
	int index = static_cast<int>(m_activeThread->frameDepth()), root = -1;
	ThreadRecord::forEachFrame(m_memory, m_activeThread->address, [&](const FrameCursor& frame) {
		--index;
		if ((frame.flags() & FRAME_EXCEPTION) != 0u) root = index;
	});
	return root;
}

bool CPU::isNonMaskableExceptionFrame(int frameIndex) const {
	return (activeFrame(frameIndex).flags() & FRAME_NMI) != 0u;
}

int CPU::getFrameRegisterCount(int frameIndex) const {
	// The frame's register window. MULTRES is not a live extent.
	const FrameCursor frame = activeFrame(frameIndex);
	return static_cast<int>(frame.end - frame.base);
}

Value CPU::readFrameRegister(int frameIndex, int registerIndex) const {
	const FrameCursor frame = activeFrame(frameIndex);
	// A live frame slot reads as its function, without the link.
	const Value value = frame.stack[frame.base + static_cast<u32>(registerIndex)];
	return valueFromTag(valueTag(value), valuePayload(value));
}

int CPU::getFrameUpvalueCount(int frameIndex) const {
	return static_cast<int>(ClosureRecord::captureCount(m_memory, activeFrame(frameIndex).closure()));
}

Value CPU::readFrameUpvalue(int frameIndex, int upvalueIndex) const {
	const u32 closure = activeFrame(frameIndex).closure();
	return Upvalue::load(m_memory, m_memory.readRamRecordWord(ClosureRecord::captureWordAddress(closure, static_cast<u32>(upvalueIndex))));
}

Value CPU::readClosureUpvalue(u32 closure, int upvalueIndex) const {
	return Upvalue::load(m_memory, ClosureRecord::captureAddress(m_memory, closure, static_cast<u32>(upvalueIndex)));
}

u32 CPU::readEpcWord() const {
	return m_cop0Words[COP0_EPC];
}

u32 CPU::readCauseWord() const {
	return m_cop0Words[COP0_CAUSE];
}

u32 CPU::readBadAddressWord() const {
	return m_cop0Words[COP0_BAD_ADDRESS];
}

u32 CPU::readLuaFaultReasonWord() const {
	return m_cop0Words[COP0_LUA_FAULT_REASON];
}

u32 CPU::readExceptionDomainWord() const {
	return m_exceptionDomainWord;
}

void CPU::writeEpcWord(u32 value) {
	m_cop0Words[COP0_EPC] = value;
}

u32 CPU::readNmiReturnEpcWord() const {
	return m_nmiReturnEpcWord;
}

void CPU::writeNmiReturnEpcWord(u32 value) {
	m_nmiReturnEpcWord = value;
}

void CPU::writeFrameExecution(
	int frameIndex,
	ExecutionDomainId executionDomainId,
	u32 functionAddress,
	u32 pc
) {
	if (allocationParked()) throw BMSX_RUNTIME_ERROR("Pending CPU work must retire before replacing code execution.");
	Blua32ExecutionImage& image = *executionImageForDomain(executionDomainId);
	if (!readFunctionRecord(image, functionAddress, executionBusSignalsForDomain(executionDomainId))
		|| (pc & (INSTRUCTION_BYTES - 1u)) != 0u || pc - m_functionRecordLatch.entry.codeAddress >= m_functionRecordLatch.entry.codeByteCount)
		throw BMSX_RUNTIME_ERROR("Frame execution must enter an instruction of its published function.");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// An editor/host redirection is not an edge taken by the guest.
	if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
	const Blua32FunctionRecordLatch& functionRecord = m_functionRecordLatch;
	const auto prototype = decodePrototype(functionRecord);
	const u32 registerCount = prototype.entry.registerCapacity();
	if (registerCount > MAX_THREAD_VALUE_SLOTS) throw LuaOutOfMemorySignal{};
	Thread& thread = *m_activeThread;
	const bool running = static_cast<size_t>(frameIndex) + 1u == thread.frameDepth();
	const u32 base = activeFrame(frameIndex).base;
	// A suspended frame gets its function's registers when a return resumes
	// it (publishCaller); only their backing is reserved here.
	if (running) {
		abortStalledMemoryWrite();
		ensureRegisterCapacity(*thread.currentFrame, static_cast<int>(registerCount) - 1);
	} else if (const size_t end = static_cast<size_t>(base) + registerCount; end > thread.stackCapacity)
		thread.resizeStack(nextPowerOfTwo(end));
	// A frame's function and domain are its closure's. A closure of this
	// function stays (image replacement rewrites closure records in place and
	// keeps their identity); only a real retarget installs another closure.
	// Cartridge slots share one address window, so the domain is compared too.
	const u32 closure = valuePayload(thread.stack.get(base - 1u));
	if (ClosureRecord::prototype(m_memory, closure) == functionAddress && ClosureRecord::domain(m_memory, closure) == executionDomainId) {
	} else if ((functionRecord.entry.flags & BLUA32_FUNCTION_STATIC) != 0u
		&& functionRecord.upvalueCount == 0u) {
		thread.setFrameClosure(base, staticClosureForRecord(prototype));
	} else {
		// The old closure stays rooted by its frame slot while the new one is allocated.
		const u32 count = ClosureRecord::captureCount(m_memory, closure);
		u32 replacement = allocateClosure(prototype, count, false);
		for (u32 index = 0; index < count; ++index)
			ClosureRecord::setCaptureAddress(m_memory, replacement, index,
				m_memory.readRamRecordWord(ClosureRecord::captureWordAddress(closure, index)));
		thread.setFrameClosure(base, replacement);
	}
	if (running) {
		CallFrame& frame = *thread.currentFrame;
		frame.executionImage = functionRecord.image;
		latchActiveExecutionImage(executionDomainId, frame.executionImage);
		frame.code = nullptr;
		frame.hotCallEntry = pc == prototype.entry.codeAddress;
		thread.setPc(pc);
		return;
	}
	// A suspended frame keeps no translation state: its position is the link
	// of the frame above it, and a return re-creates the rest from its closure.
	const size_t slot = activeFrame(frameIndex + 1).linkIndex();
	thread.stack.set(slot, frameSlotWithResume(thread.stack.get(slot), (pc - prototype.entry.codeAddress) / INSTRUCTION_BYTES));
}

u32 CPU::createClosure(CallFrame& frame) {
	const auto& record = m_functionRecordLatch;
	const u32 count = record.upvalueCount;
	if (count == 0u) {
		const auto prototype = decodePrototype(record);
		return (record.entry.flags & BLUA32_FUNCTION_STATIC) ? staticClosureForRecord(prototype) : allocateClosure(prototype, 0, false);
	}
	const bool latched = !record.romBacked;
	if (count > maxClosureCaptures(latched))
		throw LuaOutOfMemorySignal{};

	Span<const u8> view;
	if (!m_memory.bindMappedReadView(record.upvalueTableAddress, count * BLUA32_UPVALUE_RECORD_SIZE, record.busSignals, view)) {
		hardHalt(); return 0u;
	}
	const u32 closure = allocateClosure(decodePrototype(record), count, false);
	const u32 parent = frame.closureAddress(), base = frame.stackBase(), thread = frame.thread->address;
	const u32 inherited = ClosureRecord::captureCount(m_memory, parent);
	for (u32 i = 0; i < count; ++i) {
		const u32 word = readLE32(view.data() + i * BLUA32_UPVALUE_RECORD_SIZE);
		const u32 index = word & BLUA32_UPVALUE_INDEX_MASK;
		const bool local = (word & BLUA32_UPVALUE_IN_STACK_MASK) != 0u;
		if (index >= (local ? frame.registers.size() : inherited)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const u32 cell = local
			? Upvalue::capture(m_heap, thread, base + index, (word & BLUA32_UPVALUE_IMMUTABLE_MASK) != 0u, closure)
			: ClosureRecord::captureAddress(m_memory, parent, index);
		ClosureRecord::setCaptureAddress(m_memory, closure, i, cell);
	}
	return closure;
}

// LuaJIT's ins_callt reaches the callee's code in one load (LFUNC->pc).
// Here the closure names a domain and a prototype record: a call inside the
// latched domain reuses its image, and a ROM prototype is a direct index
// into that image's prepared code. Only a domain switch or first use of a
// function leaves this path.
BMSX_ALWAYS_INLINE CPU::ClosureActivation CPU::resolveClosureActivation(u32 closure) {
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	auto* image = binding.domain() == m_activeExecutionDomainId ? m_activeExecutionImage : executionImageForDomain(binding.domain());
	const u32 prototype = m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);
	if (binding.latched()) return {image, &ramCode(*image, prototype, ClosureRecord::readLatchedEntry(m_memory, closure))};
	return {image, &romCode(*image, image->romFunctions.closureVersion(prototype))};
}

// The running frame's published resume position inside its function: the link
// of the activation being entered above it. 0 for a thread's first frame.
u32 CPU::callerResumeIndex() {
	CallFrame* caller = m_activeThread->currentFrame;
	if (!caller) return 0u;
	const PreparedCode& code = caller->code ? *caller->code : codeForFrame(*caller);
	return code.index(caller->pc());
}

// A detached activation's link and the slots below it (FRAME_TYPE_DETACHED).
void CPU::writeDetachedFrameSlots(size_t slot, u32 closure, CallResultPlacement result, u32 flags) {
	auto& stack = m_activeThread->stack;
	const CallFrame* caller = m_activeThread->currentFrame;
	stack.set(slot - FrameControlSlot::CallerBase, valueInteger(caller ? caller->stackBase() : 0));
	stack.set(slot - FrameControlSlot::ReceiverBase, valueInteger(result.base));
	stack.set(slot - FrameControlSlot::ReceiverWord, valueInteger(static_cast<i32>(result.countWord())));
	stack.set(slot - FrameControlSlot::EntryMultres, valueInteger(m_activeThread->multres()));
	stack.set(slot, frameDetachedSlotValue(closure, flags | (result.implicit() ? FRAME_IMPLICIT_RESULT : 0u), callerResumeIndex()));
}

// The MULTRES a detached activation interrupted is put back when it is left.
// A protected target on a callee register saved none (FRAME_TYPE_PROTECTED).
void CPU::restoreEntryMultres(const Value* slot) {
	if ((valueHeader(*slot) & FRAME_TYPE_MASK) == FRAME_TYPE_DETACHED && (frameLinkFlags(*slot) & FRAME_SPECIAL_RETURN) != 0u)
		m_activeThread->setMultres(static_cast<i32>(valuePayload(slot[-FrameControlSlot::EntryMultres])));
}

CallFrame* CPU::pushFrame(CallFrame& caller, u32 closure, int argBase, int argCount) {
	const auto [image, code] = resolveClosureActivation(closure);
	const int callerArgBase = caller.stackBase() + argBase;
	const bool sharedStack = caller.thread == m_activeThread;
	// A thread's first frame has no callee register: it is detached.
	const int argumentBase = sharedStack ? callerArgBase : m_activeThread->stackTop() + 1 + static_cast<int>(FRAME_DETACHED_SLOTS);
	const auto admitted = ArgumentPlacement::forEntry(argumentBase, argCount, code->entry);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	// A capture still open on the callee register (or on a variadic window's
	// frame slot) could store to a live frame slot, so such a CALL is refused.
	// Both compilers call through a temporary above every live local. LuaJIT
	// has no check: its frame slots are safe only because its own compiler
	// emits every instruction.
	if (sharedStack && m_activeThread->capturesFrameSlot(placement.argumentBase, placement.frameSlot())) [[unlikely]]
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	auto* frame = m_activeThread->acquireFrame();
	m_activeThread->reserveFrame(placement.stackEnd(), valueClosure(closure));
	// The link belongs to the slot below the window. Below a variadic
	// window's arguments the callee register holds the plain closure.
	if (sharedStack) m_activeThread->stack.set(placement.argumentBase - 1, frameSlotValue(closure, static_cast<u32>(argBase - 1), callerResumeIndex()));
	else writeDetachedFrameSlots(placement.argumentBase - 1, closure, {}, 0u);
	if (placement.relocatesFormals) m_activeThread->stack.set(placement.frameSlot(), frameVarargSlotValue(closure, placement.varargDistance()));
	frame->executionImage = image;
	frame->code = code;
	m_activeThread->setPc(code->firstPc);
	frame->bindWindow(placement.stackBase, placement.capacity);
	const auto [copied, padded] = placement.formals;
	if (placement.relocatesFormals || !sharedStack)
		frame->registers.copyFrom(caller.thread->stack, 0, callerArgBase, copied, padded);
	else frame->registers.clear(copied, padded);
	if (placement.relocatesFormals) {
		if (sharedStack)
			m_activeThread->stack.clear(placement.argumentBase, copied);
		else
			m_activeThread->stack.copyFrom(caller.thread->stack, placement.varargBase, callerArgBase + placement.top(), placement.varargCount);
	}
	m_activeThread->enterFrame(frame, static_cast<int>(placement.stackEnd()));
	if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);
	return frame;
}

CallFrame* CPU::pushFrame(u32 closure, BuiltinArgsView args,
	CallResultPlacement result, u32 flags) {
	const auto [image, code] = resolveClosureActivation(closure);
	const size_t argCount = args.size();
	auto* frame = m_activeThread->acquireFrame();
	// Detached arguments have no callee register: the control slots and the
	// frame slot are reserved at the old top.
	const int argumentBase = m_activeThread->stackTop() + 1 + static_cast<int>(FRAME_DETACHED_SLOTS);
	const auto admitted = ArgumentPlacement::forEntry(argumentBase, static_cast<int>(argCount), code->entry);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	m_activeThread->reserveFrame(placement.stackEnd(), valueClosure(closure));
	// The link reads the caller's base and position from the running view,
	// which the callee's window then takes over in place.
	writeDetachedFrameSlots(placement.argumentBase - 1, closure, result, flags);
	frame->executionImage = image;
	frame->code = code;
	frame->bindWindow(placement.stackBase, placement.capacity);
	if (placement.relocatesFormals) m_activeThread->stack.set(placement.frameSlot(), frameVarargSlotValue(closure, placement.varargDistance()));
	m_activeThread->setPc(code->firstPc);
	const auto [copied, padded] = placement.formals;
	for (int i = 0; i < copied; ++i) frame->registers.set(i, args[i]);
	frame->registers.clear(copied, padded);
	for (int i = 0; i < placement.varargCount; ++i)
		m_activeThread->stack.set(placement.varargBase + i, args[placement.top() + i]);
	m_activeThread->enterFrame(frame, static_cast<int>(placement.stackEnd()));
	if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);
	return frame;
}

void CPU::writeReturnValuesFromRegisters(CallFrame& frame, CallResultPlacement result, const CallFrame& source, int sourceBase, int sourceCount) {
	if (result.isOperator()) {
		finishOperatorResult(frame, result, sourceCount ? source.registers.get(sourceBase) : valueNil());
		return;
	}
	const int base = result.base;
	const auto placement = ValuePlacement::fit(sourceCount, result.selected(sourceCount));
	if (placement.count() > 0) {
		ValueSpan& registers = ensureRegisterCapacity(frame, base + placement.count() - 1);
		// Backing growth can relocate both views; their stack offsets stay fixed.
		registers.copyFrom(source.registers, base, sourceBase, placement.copied, placement.padded);
	}
	frame.placeResultTop(result, placement.count());
}

template<class Values>
void CPU::writeReturnValues(CallFrame& frame, CallResultPlacement result, const Values& values, Value root) {
	const int valueCount = static_cast<int>(values.size());
	if (result.isOperator()) {
		finishOperatorResult(frame, result, valueCount ? values[0] : valueNil());
		return;
	}
	const int base = result.base;
	const int targetCount = result.selected(valueCount);
	if (targetCount > 0) {
		ValueSpan& registers = ensureRegisterCapacity(frame, base + targetCount - 1, root);
		const int copiedCount = std::min(valueCount, targetCount);
		values.placeInto(registers, base, copiedCount, targetCount - copiedCount);
	}
	frame.placeResultTop(result, targetCount);
}

void CPU::setRegister(CallFrame& frame, int index, Value value) {
	ValueSpan& registers = ensureRegisterCapacity(frame, index);
	registers.set(static_cast<size_t>(index), value);
}

ValueSpan& CPU::ensureRegisterCapacity(CallFrame& frame, int index, Value root) {
	if (static_cast<size_t>(index) < frame.registers.size()) {
		return frame.registers;
	}
	const size_t needed = static_cast<size_t>(index) + 1;
	size_t bucket = nextPowerOfTwo(needed);
	if (bucket < 8) {
		bucket = 8;
	}
	const size_t end = static_cast<size_t>(frame.stackBase()) + bucket;
	if (end > m_activeThread->stackCapacity) m_activeThread->resizeStack(nextPowerOfTwo(end), root);
	frame.growRegisterWindow(static_cast<int>(bucket));
	return frame.registers;
}

void CPU::clearCallStack() {
	abortStalledMemoryWrite();
	for (;;) {
		m_activeThread->setProtectedDepth(0);
		m_activeThread->closeUpvalues(0u);
		while (m_activeThread->currentFrame) leaveFrame(*m_activeThread);
		m_activeThread->stack.clear(0, m_activeThread->stackCapacity);
		m_activeThread->setStackTop(0);
		Thread* thread = m_activeThread;
		thread->setStatus(ThreadStatus::Dead);
		thread->setEntry(0u);
		thread->setError(valueNil());
		if (thread == &m_rootView) break;
		const u32 resumer = thread->resumer();
		thread->setResumer(0u);
		m_activeThread = resumer == 0u ? &m_rootView : &bindThread(resumer);
	}
	m_rootView.setStatus(ThreadStatus::Running);
	m_completionThreadAddress = m_rootView.address;
	m_runSignals &= ~RunThreadSwitch;
}


BuiltinResultsScratchScope CPU::acquireBuiltinResultScratch() {
	BuiltinResults& out = m_builtinResultScratch.get(m_builtinResultScratchIndex);
	m_builtinResultScratchIndex += 1;
	return BuiltinResultsScratchScope(*this, out);
}

CPU::LocalRootsScope CPU::acquireLocalRoots() {
	return LocalRootsScope(*this);
}

void CPU::releaseLocalRoots(size_t base) {
	m_localRoots.resize(base);
	m_localRootScopeDepth -= 1;
	m_stringPool.endLocalRoots();
}

void CPU::trackLocalRoot(Value value) {
	if (m_localRootScopeDepth > 0) {
		m_localRoots.push_back(value);
	}
}

void CPU::markRootHead(GcHeap& heap) {
	// Opcode metamethod selectors stay interned independently of guest tables.
	heap.markString(heap.indexKey);
	heap.markString(heap.newIndexKey);
	heap.markString(heap.lengthKey);
	heap.markString(heap.callKey); heap.markString(heap.closeKey); heap.markString(heap.concatKey); heap.markString(heap.equalKey); heap.markString(heap.lessKey); heap.markString(heap.lessEqualKey);
	heap.markString(heap.metatableKey); heap.markString(heap.toStringKey); heap.markString(heap.nameKey); heap.markString(heap.packCountKey);
	heap.markValue(m_errorInErrorHandlingValue);
	for (const Value value : m_luaFaultErrorValues) heap.markValue(value);
	heap.markValue(m_heap.stringIndexTable);
	if (allocationParked()) markPendingAllocationRoots(heap);
}

void CPU::markScopedRoots(GcHeap& heap) {
	for (size_t scratchIndex = 0; scratchIndex < m_builtinResultScratchIndex; ++scratchIndex) {
		BuiltinResults& scratch = m_builtinResultScratch.get(scratchIndex);
		for (size_t valueIndex = 0; valueIndex < scratch.size(); ++valueIndex) {
			heap.markValue(scratch[valueIndex]);
		}
	}
	for (const Value value : m_localRoots) {
		heap.markValue(value);
	}
}

size_t CPU::rootBankSlots(GcRootBank bank) const {
	if (bank == GcRootBank::SystemGlobals) return m_systemGlobalBank.count();
	if (bank == GcRootBank::Globals) return m_globalBank.count();
	if (bank == GcRootBank::TraceConstants) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		return m_nativeTraceRoots.size();
#else
		return 0;
#endif
	}
	if (bank == GcRootBank::Completion) return m_completionValueCount;
	const auto& image = m_executionImagesByDomain[static_cast<u32>(bank) - static_cast<u32>(GcRootBank::SystemConstants)];
	return image ? image->constantStringRoots.size() : 0u;
}

void CPU::markRootBank(GcHeap& heap, GcRootBank bank, size_t first, size_t end) {
	if (bank <= GcRootBank::Globals) {
		const auto& names = bank == GcRootBank::SystemGlobals ? m_systemGlobalBank : m_globalBank;
		const auto slots = names.values();
		for (size_t slot = first; slot < end; ++slot) {
			heap.markString(names.name(slot));
			heap.markValue(slots.get(slot));
		}
		return;
	}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (bank == GcRootBank::TraceConstants) {
		m_nativeTraceRoots.mark(heap, first, end);
		return;
	}
#endif
	if (bank == GcRootBank::Completion) {
		for (size_t slot = first; slot < end; ++slot) heap.markValue(m_completionValues.get(slot));
		return;
	}

	const auto& roots = m_executionImagesByDomain[static_cast<u32>(bank) - static_cast<u32>(GcRootBank::SystemConstants)]->constantStringRoots;
	for (size_t slot = first; slot < end; ++slot) heap.markString(roots[slot]);
}

void CPU::markRootThreads(GcHeap& heap) {
	heap.markThread(m_rootView.address);
	if (m_activeThread) heap.markThread(m_activeThread->address);
	heap.markThread(m_completionThreadAddress);
}

// end repeated-sequence-acceptable

} // namespace bmsx
