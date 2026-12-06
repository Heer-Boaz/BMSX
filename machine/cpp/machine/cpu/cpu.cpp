#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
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

	u32 prefix(const Memory& memory, u32 frame) {
		const u32 base = memory.readRamRecordWord(frame + u32(FrameField::StackBase));
		const u32 end = base + memory.readRamRecordWord(frame + u32(FrameField::StackCapacity));
		u32 top = lowest < end ? std::min(end, highestTop) : base;
		while (next) {
			const u32 slot = (memory.readRamRecordWord(next + UPVALUE_WORD_REF) - stackOffset) / sizeof(u32);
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
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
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
	constexpr u32 constantSlotBytes = sizeof(u32) + sizeof(u8);
	if (constantCount > MAIN_RAM_SIZE / constantSlotBytes
		|| static_cast<u64>(globalNameCount) + systemGlobalNameCount > MAIN_RAM_SIZE / sizeof(u32)) {
		throw BMSX_RUNTIME_ERROR("BLua32 image bank extents exceed main RAM.");
	}
	image->romFunctions = Blua32RomFunctionDirectory::read(m_memory, executionDomainId, header);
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
		const ValueSpan constants(m_memory, image->constantBase, image->constantBase + constantCount * 4u, constantCount);
		if (!restoring) decodeConstantPool(executionDomainId, constantTableAddress, constants);
		image->constPool = constants;
		for (u32 slot = 0; slot < constantCount; ++slot) {
			if (constants.tag(slot) != ValueTag::String) continue;
			const StringId id = constants.payload(slot);
			if (isRamStringId(id)) image->constantStringRoots.push_back(id);
		}
	}
	return image;
}

void CPU::admitImageReplacement(const Blua32ExecutionImage& image, std::vector<u32>& retainedCaptures) {
	const auto* previous = m_executionImagesByDomain[static_cast<size_t>(image.executionDomainId + 1)].get();
	if (image.romFunctions.mappedCode && (!previous || previous->romFunctions.mappedCode)) return;
	struct Admission {
		const Memory& memory;
		const GcHeap& heap;
		const Blua32ExecutionImage* previous;
		const Blua32ExecutionImage& image;
		std::vector<u32>& captures;
	} admission{m_memory, m_heap, previous, image, retainedCaptures};
	// A dormant coroutine may not have a host Thread view. Walk the allocated
	// records before changing banks or rebinding any retained frame view.
	m_heap.visitObjectRecords(&admission, [](void* context, u32 address) {
		const auto& [memory, heap, previous, image, captures] = *static_cast<const Admission*>(context);
		const u8 kind = memory.readRamRecordByte(address);
		if (kind == static_cast<u8>(ValueTag::Closure)) {
			const ClosureRecord::BindingFlags binding{memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)};
			if (binding.latched() || binding.domain() != image.executionDomainId || heap.sweepGarbage(address)) return;
			const u32 function = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
			const auto* prior = previous && !previous->romFunctions.mappedCode ? previous->romFunctions.find(function) : nullptr;
			const auto* next = image.romFunctions.find(function);
			if (!prior || image.romFunctions.mappedCode || !next || prior->upvalueCount != next->upvalueCount) {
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
			const u32 depth = ThreadRecord::count(memory, address, ThreadField::FrameDepth);
			const auto storage = ThreadRecord::storageLayout(memory, address);
			const u32 head = ThreadRecord::read(memory, address, ThreadField::OpenHead);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			OpenCaptureWindows open{head, storage.block & RAM_RECORD_WORD_MASK};
#endif
			bool replaced = false;
			for (u32 i = depth; i-- > 0u;) {
				const u32 frame = storage.frameAddress(i);
				const u32 flags = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::Flags));
				if (frameExecutionBank(flags) != image.executionDomainId) continue;
				replaced = true;
				const u32 function = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::Function));
				const u32 pc = memory.readRamRecordWord(frame + static_cast<u32>(FrameField::Pc));
				if ((previous && previous->romFunctions.mappedCode != image.romFunctions.mappedCode)
					|| !image.admitsFunctionPc(function, pc)) {
					throw BMSX_RUNTIME_ERROR("Replacement image does not preserve a retained frame continuation.");
				}
				if (const auto* prior = previous ? previous->romFunctions.find(function) : nullptr) {
					const auto* next = image.romFunctions.find(function);
					if (!next || prior->entry.numParams != next->entry.numParams || prior->entry.maxStack != next->entry.maxStack
						|| prior->entry.flags != next->entry.flags || prior->upvalueCount != next->upvalueCount) {
						throw BMSX_RUNTIME_ERROR("Replacement image does not preserve a retained frame layout.");
					}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					if (head) next->retainedOpenSlots = std::max(next->retainedOpenSlots, open.prefix(memory, frame));
#endif
				}
			}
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

void CPU::resumeFrameBank() {
	if (auto* frame = m_activeThread->currentFrame) resumeFrameBank(*frame);
}

void CPU::resumeFrameBank(CallFrame& frame) {
	const auto domain = frame.savedExecutionBank();
	if (domain == m_activeExecutionDomainId && frame.executionImage == m_activeExecutionImage) return;
	auto* image = executionImageForDomain(domain);
	if (image != frame.executionImage) {
		frame.executionImage = image;
		frame.decodedPage = nullptr;
		frame.compilationEntry = true;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		frame.nativeContinuationCells = {};
#endif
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
			for (auto* frame = thread.firstFrame; frame; frame = frame->next) {
				if (frame->executionImage != previousImage.get()) continue;
				frame->executionImage = activatedImage;
				frame->decodedPage = nullptr;
				frame->compilationEntry = true;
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
	result.entry = {record.codeAddress, record.numParams, record.maxStack, record.flags};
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


void CPU::invalidateDecodedWords(u64 key, u32 firstWord, u32 endWord) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (m_nativeTrace.phase != NativeTraceRecording::Idle && std::ranges::any_of(m_nativeTrace.pages,
		[key](const auto& page) { return page.decoded->mapping.key == key; })) m_nativeTrace.cancel();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (m_nativeCompilerWorker && !m_nativeCompilerWorker->idle()
		&& std::ranges::find(m_pendingNativeCompilation.sources(), key, &NativeCodeSourcePage::key)
			!= m_pendingNativeCompilation.sources().end())
		m_pendingNativeCompilation.invalidated = true;
#endif
	const u32 firstPredecessor = firstWord >= DECODED_DEPENDENCY_PREDECESSOR_WORDS
		? firstWord - DECODED_DEPENDENCY_PREDECESSOR_WORDS : 0u;
	const u32 predecessorEnd = std::min(firstWord, static_cast<u32>(DECODED_PAGE_WORDS));
	for (const std::unique_ptr<Blua32ExecutionImage>& image : m_executionImagesByDomain) {
		if (!image) {
			continue;
		}
		if (auto* page = image->decodedPages.find(key)) {
			auto& decodedPage = *page;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			decodedPage.retireNativeBlocks(firstWord, endWord);
#endif
			for (u32 index = firstPredecessor; index < predecessorEnd; ++index) {
				u8& refresh = decodedPage.refreshState[index];
				if ((refresh & DECODED_REFRESH_DECODE) != 0u) continue;
				const auto& decoded = decodedPage.words[index];
				const u32 ownEnd = index + decoded.width;
				if (ownEnd > firstWord) {
					refresh = DECODED_REFRESH_DECODE;
				} else if (ownEnd + 2u > firstWord && decodedDispatchCanFuse(decoded.op)
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					&& (!decodedPage.nativeBlocks || !decodedPage.nativeBlocks->entry(index))
#endif
				) {
					refresh |= DECODED_REFRESH_FUSION;
				}
			}
			if (firstWord < DECODED_PAGE_WORDS) {
				if (endWord == firstWord + 1u) {
					decodedPage.refreshState[firstWord] = DECODED_REFRESH_DECODE;
				} else {
					std::fill(
						decodedPage.refreshState.begin() + firstWord,
						decodedPage.refreshState.begin() + endWord,
						DECODED_REFRESH_DECODE
					);
				}
			}
		}
	}
}

void CPU::bindPhysicalFrames(Thread& thread) {
	thread.bindFrameViews();
	for (auto* frame = thread.currentFrame; frame; frame = frame->previous)
		frame->executionImage = m_executionImagesByDomain[static_cast<size_t>(frame->savedExecutionBank() + 1)].get();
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
	invalidateDecodedWords(key, firstWord, endWord);
	if (firstWord < DECODED_DEPENDENCY_PREDECESSOR_WORDS && key >= MAPPED_PAGE_BYTE_SIZE) {
		invalidateDecodedWords(
			key - MAPPED_PAGE_BYTE_SIZE,
			DECODED_PAGE_WORDS + firstWord,
			DECODED_PAGE_WORDS + endWord
		);
	}
}

void CPU::invalidateMappedRange(u64 firstKey, u64 endKey) {
	const u32 address = static_cast<u32>(firstKey);
	const u32 end = static_cast<u32>(endKey);
	if ((address == SYSTEM_ROM_BASE && end == SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
		|| (address == CART_ROM_BASE && end == CART_ROM_END)) {
		const u32 index = mappedPageDomainIndex(firstKey);
		const auto& resident = m_executionImagesByDomain[index];
		if (resident && !resident->romFunctions.mappedCode)
			m_unpublishedRomMask |= executionDomainBit(resident->executionDomainId);
	}
	const u64 invalidationStart = firstKey >= MAPPED_PAGE_BYTE_SIZE
		? firstKey - MAPPED_PAGE_BYTE_SIZE
		: 0u;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (m_nativeTrace.phase != NativeTraceRecording::Idle && std::ranges::any_of(m_nativeTrace.pages, [&](const auto& page) {
		return page.decoded->mapping.key >= invalidationStart && page.decoded->mapping.key < endKey;
	})) m_nativeTrace.cancel();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	if (m_nativeCompilerWorker && !m_nativeCompilerWorker->idle()
		&& std::ranges::any_of(m_pendingNativeCompilation.sources(), [&](const NativeCodeSourcePage& source) {
			return source.key >= invalidationStart && source.key < endKey;
		}))
		m_pendingNativeCompilation.invalidated = true;
#endif
	for (const std::unique_ptr<Blua32ExecutionImage>& image : m_executionImagesByDomain) {
		if (!image) {
			continue;
		}
		// The key's low word is the mapped address, even for a socket-specific
		// ROM install. Any execution image may have used system ROM records.
		if (address < SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE
			|| (address >= CART_ROM_BASE && address < CART_ROM_END)) {
			image->romCallBindings.fill({});
		}
		for (const auto& entry : image->decodedPages.entries()) {
			auto& [key, page] = *entry;
			if (key >= invalidationStart && key < endKey) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				page.retireNativeBlocks();
#endif
				// The physical mapping has already changed. Rebind in place:
				// suspended frames and the native directory retain the page itself.
				m_memory.bindMappedPage(static_cast<u32>(key),
					mappedBusSignalsForCartridgeSlot(mappedPageDomainIndex(key) == 2u) | MAPPED_BUS_INSTRUCTION_FETCH,
					page.mapping);
				page.refreshState.fill(DECODED_REFRESH_DECODE);
			}
		}
	}
}

DecodedInstructionPage& CPU::decodedPageForFrame(CallFrame& frame, u32 pc) {
	const u32 pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
	// Banked keys carry a nonzero high lane; an address-only hit is unbanked.
	if (frame.decodedPage && frame.decodedPage->mapping.key == pageAddress) return *frame.decodedPage;
	const auto slot = m_memory.cartridgeController().selectedSlot(m_executionBusSignals);
	const u64 key = mappedPageAddressKey(pageAddress, slot);
	if (frame.decodedPage && frame.decodedPage->mapping.key == key) {
		return *frame.decodedPage;
	}
	auto& directory = frame.executionImage->decodedPages;
	auto* page = directory.find(key);
	if (!page) {
		MappedPageBinding binding;
		m_memory.bindMappedPage(pageAddress, mappedBusSignalsForCartridgeSlot(slot) | MAPPED_BUS_INSTRUCTION_FETCH, binding);
		page = &directory.bind(binding);
	}
	frame.decodedPage = page;
	frame.compilationEntry = true;
	return *page;
}


// A zero width requires an architectural fetch, including a cross-page WIDE fault.
static inline u32 backedSkipWidth(const DecodedInstructionPage& page, u32 offset) {
	if (!(page.refreshState[offset] & DECODED_REFRESH_DECODE)) return page.words[offset].width;
	if (!page.mapping.readBytes) return 0;
	const u32 head = readLE32(page.mapping.readBytes + offset * INSTRUCTION_BYTES);
	if (instructionOpcode(head) != static_cast<u8>(OpCode::WIDE)) return 1;
	return offset + 1u < DECODED_PAGE_WORDS ? 2u : 0u;
}

void CPU::skipNextInstruction(CallFrame& frame) {
	const u32 pc = frame.readControl(FrameField::Pc);
	DecodedInstructionPage& page = decodedPageForFrame(frame, pc);
	const u32 offset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
	u32 width = backedSkipWidth(page, offset);
	if (!width) {
		if (!decodeInstruction(frame, page, offset, pc, false)) return;
		width = page.words[offset].width;
	}
	frame.writeControl(FrameField::Pc, pc + width * INSTRUCTION_BYTES);
}

bool CPU::readFunctionRecord(
	Blua32ExecutionImage& image,
	u32 address,
	MappedBusSignals busSignals
) {
	m_functionRecordLatch.image = &image;
	m_functionRecordLatch.busSignals = busSignals;
	m_functionRecordLatch.address = address;
	m_functionRecordLatch.romBacked = false;
	if (!image.romFunctions.mappedCode) {
		if (m_unpublishedRomMask & executionDomainBit(image.executionDomainId)) return false;
		if (const auto* version = image.romFunctions.find(address)) {
			m_functionRecordLatch.romBacked = true;
			m_functionRecordLatch.codeAddress = version->entry.codeAddress;
			m_functionRecordLatch.numParams = version->entry.numParams;
			m_functionRecordLatch.maxStack = version->entry.maxStack;
			m_functionRecordLatch.flags = version->entry.flags;
			m_functionRecordLatch.upvalueTableAddress = version->upvalueTableAddress;
			m_functionRecordLatch.upvalueCount = version->upvalueCount;
			return true;
		}
		if (address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE || address - CART_ROM_BASE < CART_ROM_SIZE) return false;
	}
	Span<const u8> view;
	if (!m_memory.bindMappedReadView(address, BLUA32_FUNCTION_RECORD_SIZE, busSignals, view)) return false;
	m_functionRecordLatch.romBacked = address < RAM_BASE || (address >= CART_ROM_BASE && address < CART_ROM_END);
	const auto* record = view.data();
	m_functionRecordLatch.codeAddress = readLE32(record + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET);
	m_functionRecordLatch.numParams = readLE32(record + BLUA32_FUNCTION_NUM_PARAMS_OFFSET);
	m_functionRecordLatch.maxStack = readLE32(record + BLUA32_FUNCTION_MAX_STACK_OFFSET);
	m_functionRecordLatch.flags = readLE32(record + BLUA32_FUNCTION_FLAGS_OFFSET);
	m_functionRecordLatch.upvalueTableAddress = readLE32(record + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
	m_functionRecordLatch.upvalueCount = readLE32(record + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
	return image.admitsFunctionPc(address, m_functionRecordLatch.codeAddress);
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
		|| (m_functionRecordLatch.flags & BLUA32_FUNCTION_STATIC) == 0u) {
		hardHalt();
		return;
	}
	clearCallStack();
	latchActiveExecutionImage(m_functionRecordLatch.image->executionDomainId, m_functionRecordLatch.image);
	m_programExecutionDomainId = m_functionRecordLatch.image->executionDomainId;
	m_cop0Words[COP0_STATUS] = m_functionRecordLatch.image->executionDomainId >= 0
		? CPU_STATUS_CART_ENTRY
		: CPU_STATUS_SYSTEM_ENTRY;
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
	m_interruptEventPending = false;
	m_runSignals &= ~(RunMemoryBlocked | RunHardHalted | RunYield);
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
	m_runSignals &= ~RunYield;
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
	state.haltedUntilIrqThreadAddress = m_haltedUntilIrqThreadAddress;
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
	state.haltedUntilIrqFrameDepth = m_haltedUntilIrqFrameDepth;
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
			const auto storage = ThreadRecord::storageLayout(cpu.m_memory, address);
			OpenCaptureWindows open{head, storage.block & RAM_RECORD_WORD_MASK};
			const u32 depth = ThreadRecord::count(cpu.m_memory, address, ThreadField::FrameDepth);
			for (u32 i = depth; i-- > 0u;) {
				const u32 frame = storage.frameAddress(i);
				const u32 prefix = open.prefix(cpu.m_memory, frame);
				if (!prefix) continue;
				const auto domain = frameExecutionBank(cpu.m_memory.readRamRecordWord(frame + u32(FrameField::Flags)));
				const auto& image = cpu.m_executionImagesByDomain[domain + 1];
				const u32 function = cpu.m_memory.readRamRecordWord(frame + u32(FrameField::Function));
				if (const auto* v = image ? image->romFunctions.find(function) : nullptr)
					v->retainedOpenSlots = std::max(v->retainedOpenSlots, prefix);
			}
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
	m_haltedUntilIrqFrameDepth = state.haltedUntilIrqFrameDepth;
	m_haltedUntilIrqThreadAddress = state.haltedUntilIrqThreadAddress;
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
	m_haltedUntilIrqFrameDepth = static_cast<int>(m_activeThread->frameDepth());
	m_haltedUntilIrqThreadAddress = m_activeThread->address;
	m_runSignals &= ~RunYield;
}

void CPU::hardHalt() {
	m_runSignals = (m_runSignals & ~RunYield) | RunHardHalted;
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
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
			ThreadRecord::invokeDiagnostic(m_heap, id, args, out);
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
			u32 closure = !args.empty() && valueIsClosure(args[0]) ? asClosure(args[0], m_heap) : 0u;
			if (!closure) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			out.push_back(valueThread(createThread(closure)));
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
	for (u32 depth = ThreadRecord::count(m_memory, address, ThreadField::FrameDepth); depth != 0u; --depth) {
		const u32 flags = m_memory.readRamRecordWord(layout.frameAddress(depth - 1u) + static_cast<u32>(FrameField::Flags));
		if ((flags & (FRAME_EXCEPTION | FRAME_COMPLETION)) != 0u) return false;
	}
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
		const auto closure = m_heap.closureRecordAddress(target->entry());
		if (supplied.frame) pushFrame(*supplied.frame, closure, supplied.base, supplied.count, {}, 0u);
		else pushFrame(closure, supplied.values(), {}, 0u, 0u);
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
	for (auto* frame = thread->currentFrame; frame; frame = frame->previous)
		if (frame->hasControlFlag(FRAME_EXCEPTION | FRAME_COMPLETION)) return false;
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
	callBuiltinFunction(id, arguments.values(), out, result.limit());
	if (m_activeThread->frameDepth() != 0 && m_activeThread->currentFrame == &frame) {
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
	CallFrame& caller = protectedCaller(continuationIndex);
	if (valueIsClosure(target)) {
		u32 closure = asClosure(target, m_heap);
		if (!closure) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		auto* frame = arguments.frame
			? pushFrame(*arguments.frame, closure, arguments.base, arguments.count, {}, caller.readControl(FrameField::Pc) - INSTRUCTION_BYTES)
			: pushFrame(closure, arguments.values(), {}, 0u, m_currentInstructionPc);
		if (frame) frame->writeControl(FrameField::Protected, continuationIndex);
		return;
	}
	if (valueIsBuiltinFunction(target)) {
		const auto builtin = asBuiltinFunctionId(target);
		instructionBudgetRemaining -= BUILTIN_CYCLES[static_cast<size_t>(builtin)];
		if (builtin == BuiltinFunctionId::PCall || builtin == BuiltinFunctionId::XPCall) {
			const auto parent = m_activeThread->protectedResult(continuationIndex);
			const bool implicit = parent.extendsTop() || (m_activeThread->protectedWord(continuationIndex, ProtectedField::Flags) & PROTECTED_CALL_KIND_MASK) == static_cast<u32>(ProtectedCallKind::XPCallHandler);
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
		invokeCallableTable(caller, {}, target, arguments, continuationIndex, false);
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
	if ((flags & PROTECTED_CALL_PARENT) == 0u || !m_activeThread->protectedResult(continuationIndex).extendsTop()) return false;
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
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
	m_runSignals &= ~RunYield;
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
		const bool hadHaltLatch = m_haltedUntilIrqFrameDepth >= 0;
		const u32 returnCauseWord = m_cop0Words[COP0_CAUSE];
		const u32 returnEpcWord = m_cop0Words[COP0_EPC];
		const u32 returnBadAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
		const u32 returnLuaFaultReasonWord = m_cop0Words[COP0_LUA_FAULT_REASON];
		const u32 returnExceptionDomainWord = m_exceptionDomainWord;
		enterException(
			*m_systemImage,
			m_systemExceptionFunctionAddress,
			CPU_CAUSE_NMI,
			m_activeThread->currentFrame->readControl(FrameField::Pc)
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
		const bool hadHaltLatch = m_haltedUntilIrqFrameDepth >= 0;
		enterException(image, image.irqFunctionAddress, CPU_CAUSE_IRQ, m_activeThread->currentFrame->readControl(FrameField::Pc));
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	return false;
}

CallFrame* CPU::enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord) {
	interruptedFrame.writeControl(FrameField::Pc, m_currentInstructionPc);
	return enterException(*m_systemImage, m_systemExceptionFunctionAddress, causeWord, m_currentInstructionPc);
}

void CPU::enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(interruptedFrame, causeWord);
}

void CPU::enterInstructionFetchException(CallFrame& interruptedFrame, u32 causeWord, u32 pc) {
	instructionBudgetRemaining -= 1;
	interruptedFrame.writeControl(FrameField::Pc, pc);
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
	frame.thread->closeUpvalues(frame.stackBase());
	m_activeThread->leaveFrame();
	resumeFrameBank();
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
		| ((m_cop0Words[COP0_STATUS] >> 2u) & CPU_STATUS_RFE_RESTORE_MASK);
	if (m_activeThread->frameDepth() != 0) {
		auto& caller = *m_activeThread->currentFrame;
		caller.writeControl(FrameField::Pc, returnPc);
		caller.compilationEntry = true;
	}
	if (returnFromNmi) {
		m_cop0Words[COP0_CAUSE] = m_nmiReturnCauseWord;
		m_cop0Words[COP0_EPC] = m_nmiReturnEpcWord;
		m_cop0Words[COP0_BAD_ADDRESS] = m_nmiReturnBadAddressWord;
		m_cop0Words[COP0_LUA_FAULT_REASON] = m_nmiReturnLuaFaultReasonWord;
		m_exceptionDomainWord = m_nmiReturnExceptionDomainWord;
	}
	if (auto* caller = m_activeThread->currentFrame; caller && caller->executionImage
		&& !caller->executionImage->admitsFunctionPc(caller->readControl(FrameField::Function), returnPc)) {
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
		return pushFrame(closure, {}, {}, FRAME_EXCEPTION | (causeWord == CPU_CAUSE_NMI ? FRAME_NMI : 0), epcWord);
	} catch (const LuaOutOfMemorySignal&) {
		// Failure to admit an exception vector cannot recursively trap.
		hardHalt();
		return nullptr;
	}
}

void CPU::clearHaltAfterAcceptedInterrupt() {
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
	m_runSignals &= ~RunYield;
}

void CPU::blockMappedWrite(CallFrame& frame, uint32_t address) {
	frame.writeControl(FrameField::Pc, m_currentInstructionPc);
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

inline CPU::GrantAdmission CPU::admitGrant(const Thread& thread, int targetDepth, int remainingCycles) {
	const int depth = static_cast<int>(thread.frameDepth());
	if (depth <= targetDepth || (m_runSignals & (RunHardHalted | RunMemoryBlocked)) != 0u
		|| (m_haltedUntilIrqThreadAddress == thread.address && m_haltedUntilIrqFrameDepth == depth))
		return GrantAdmission::Halted;
	if ((m_runSignals & RunYield) != 0u) return GrantAdmission::RequestedYield;
	if (remainingCycles <= 0) return GrantAdmission::Yielded;
	if (m_heap.finalMarkPending()) {
		// lj_trace_exit drives atomic collection with a published stack. A
		// scheduled BMSX grant hands it to bounded host pulses; direct calls
		// have no scheduler, so finish the remark here, at zero guest cost.
		if (m_runKind == CpuRunKind::Scheduled) return GrantAdmission::Yielded;
		m_heap.finishFinalMark();
	}
	return GrantAdmission::Admitted;
}

// Keep the cold frame/history writes out of each opcode's boundary path.
// Pass the resident state by value: ordinary dispatch need not spill it for a callee.
BMSX_NOINLINE void CPU::publishScalarFrontier(CallFrame& frame, u32 pc, u32 issuedEnd, u32 nextPc,
	int top, int publishedTop) {
	m_currentInstructionPc = pc;
	lastPc = issuedEnd - INSTRUCTION_BYTES;
	frame.writeControl(FrameField::Pc, nextPc);
	if (top != publishedTop) frame.setTop(top);
}

template <bool Instrumented>
RunResult CPU::runLoop(
	int targetDepth,
	int instructionBudget
) {
	instructionBudgetRemaining = instructionBudget;
	BMSX_TRACE_ONLY(NativeTraceGrant traceGrant(m_traceObserver, instructionBudgetRemaining);)
	Thread& thread = *m_activeThread;
	ExecutionHookBinding hookBinding;
	if constexpr (Instrumented) {
		hookBinding = m_executionHookBinding;
	}
	CallFrame* frame = nullptr;
	Blua32ExecutionImage* image = nullptr;
	DecodedInstruction* decoded;
	DecodedInstructionPage* decodedPage = nullptr;
	u32 pageAddress = 0;
	u32 pc = 0;
	u32 nextPc = 0;
	u32 issuedEnd = 0;
	int registerTop = 0;
	int publishedTop = 0;
	CallFrame* scalarFrame = nullptr;
	// Keep the issuing prefix and its encoded end distinct from a taken branch.
	// Helpers, faults, observers and grant exits see a published frontier.
#define PUBLISH_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		if (scalarFrame) { \
			publishScalarFrontier(*scalarFrame, pc, issuedEnd, nextPc, registerTop, publishedTop); \
			scalarFrame = nullptr; \
		} \
	} \
} while (0)
#define RESUME_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		nextPc = frame->readControl(FrameField::Pc); \
		publishedTop = registerTop = frame->readWindow(FrameField::Top); \
		scalarFrame = frame; \
		canReuseFrame = canReuseFrame && !m_heap.finalMarkPending(); \
	} \
} while (0)
	bool canReuseFrame = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if constexpr (!Instrumented) {
#if defined(__GNUC__) && !defined(_MSC_VER)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#define GUEST_TARGET(name) &&op_##name
#define INTERNAL_TARGET(name) &&op_##name
#else
#define GUEST_TARGET(name) u8(OpCode::name)
#define INTERNAL_TARGET(name) u8(DecodedDispatchOp::name)
#endif
		static constinit const NativeTraceRecording::Dispatch targets[] = {
			{
#define OP(name) GUEST_TARGET(name),
#include "spec/blua32/opcode_list.inl"
#undef OP
#define OP(name) INTERNAL_TARGET(name),
#include "machine/cpu/decoded_dispatch_list.inl"
#undef OP
			},
			[](NativeTraceRecording::Handler record) constexpr {
				NativeTraceRecording::Dispatch row{};
				row.fill(record);
				return row;
			}(INTERNAL_TARGET(NativeRecord))
		};
#undef INTERNAL_TARGET
#undef GUEST_TARGET
#if defined(__GNUC__) && !defined(_MSC_VER)
#pragma GCC diagnostic pop
#endif
		if (!m_nativeTrace.ordinary) m_nativeTrace.dispatch = m_nativeTrace.ordinary = targets;
	}
	const NativeBlock* nativeBlock = nullptr;
	int nativeFirstDispatchCycles = 0;
	NativeCpuRunState nativeState(*this, targetDepth);
	BMSX_TRACE_ONLY(nativeState.state.traceGrant = &traceGrant;
		const auto traceScalarIssue = [&] {
			const u8 context = (m_nativeTrace.phase == NativeTraceRecording::Recording ? ScalarRecording : 0)
				| (m_heap.finalMarkPending() ? ScalarAtomic : 0) | (Instrumented ? ScalarHook : 0)
				| (nativeState.replay && nativeState.replay->pending && nativeState.replay->pc == pc ? ScalarRestart : 0);
			traceGrant.at(NativeTraceTier::Scalar, pc, decoded->op, instructionBudgetRemaining,
				decoded->dispatchOp, context, frame->compilationEntry, nativeSourceOpcode(decoded->op));
		};)
#define OBSERVE_SCALAR_ARITHMETIC(left, right) do { \
	if constexpr (!Instrumented) { \
		if (nativeState.replay && nativeState.replay->pc == pc && nativeState.replay->arithmetic) { \
			const auto assumption = *nativeState.replay->arithmetic; \
			nativeState.replay.reset(); \
			observeNativeArithmeticReplay(*decodedPage, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES, \
				assumption, left, right); \
		} else if (decoded->dispatchOp != u8(DecodedDispatchOp::NativeBlock) || nativeState.replay) { \
			if (decoded->observeNativeNumericTypes(left, right) && nativeState.replay \
				&& !nativeState.replay->pending && nativeState.state.frame == frame) \
				widenCompiledArithmetic(*decodedPage, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES); \
		} \
	} \
} while (0)
#endif
	for (;;) {
		try {
			auto admission = admitGrant(thread, targetDepth, instructionBudgetRemaining);
			if (admission == GrantAdmission::Admitted && m_pendingMemory.kind != PendingMemoryKind::None) {
				resumePendingMemoryOperation();
				admission = admitGrant(thread, targetDepth, instructionBudgetRemaining);
			}
			switch (admission) {
				case GrantAdmission::Admitted: break;
				case GrantAdmission::Halted: return RunResult::Halted;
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
							interruptedFrame->readControl(FrameField::Pc)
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
					// The next instruction belongs to the interrupt handler; retry admission
					// for the suspended instruction after RFE instead.
					nativeState.replay.reset();
					nativeState.resumeTracePc.reset();
					nativeState.hotGuard = {};
#endif
					enterPendingInterrupt();
					continue;
				}
			}
			goto dispatch_fetch;

dispatch_fetch:
			pc = frame->readControl(FrameField::Pc);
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
			if constexpr (!Instrumented) publishedTop = registerTop = frame->readWindow(FrameField::Top);
			pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
			decodedPage = &decodedPageForFrame(*frame, pc);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
dispatch_bound_page:
			if constexpr (!Instrumented) {
				if (nativeState.resumeTracePc) {
					const bool atTarget = *nativeState.resumeTracePc == pc;
					nativeState.resumeTracePc.reset();
					const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
					BMSX_TRACE_ONLY(const char* decision;)
					if (auto origin = std::exchange(nativeState.hotGuard, {}); origin.exit) {
						BMSX_TRACE_ONLY(decision = "private-snapshot";)
						if (atTarget && origin.parent->m_cache && m_nativeTrace.phase == NativeTraceRecording::Idle)
							startNativeRecording(*frame, pc, nativeState.cartridgeSlot, std::move(origin), {});
					} else if (atTarget && m_nativeTrace.phase != NativeTraceRecording::Recording
						&& !image->romFunctions.mappedCode && !decodedPage->mapping.writeWatch.groups
						&& decodedPage->mapping.cacheable && m_heap.nativeGrantAllowed()) {
						// A materialized continuation has no parent register map.
						// Like trace_hotside, observe actual exits before recording;
						// one traversal through cold startup code is not a trace.
						auto& heat = decodedPage->nativeVisits[word];
						BMSX_TRACE_ONLY(decision = "attempts-spent";)
						if (heat < NATIVE_SIDE_EXIT_THRESHOLD - 1) {
							++heat;
							BMSX_TRACE_ONLY(decision = "cold-receiver";)
						} else if (heat < NATIVE_SIDE_EXIT_THRESHOLD + NATIVE_SIDE_EXIT_TRIES - 1) {
							hotNativeRoot(*frame, {.pc = pc});
							BMSX_TRACE_ONLY(decision = "hot-not-started";)
							if (m_nativeTrace.phase == NativeTraceRecording::Recording) {
								++heat;
								BMSX_TRACE_ONLY(decision = "started-recording";)
							}
						}
					}
					BMSX_TRACE_ONLY(else decision = !atTarget ? "changed-pc"
						: m_nativeTrace.phase == NativeTraceRecording::Recording ? "recorder-busy"
						: image->romFunctions.mappedCode ? "mapped-code" : decodedPage->mapping.writeWatch.groups ? "write-watched"
						: !decodedPage->mapping.cacheable ? "uncacheable" : "collector";
						if (m_traceObserver) m_traceObserver->continuation(decision);)
				}
			}
#endif
			u32 pageOffset;
			u8 refresh;
			nextPc = pc;
			pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
			refresh = decodedPage->refreshState[pageOffset];
			// A failing decode has not issued an instruction in this domain.
			// On a resident page publish the domain once, not for each scalar op.
			if (!(refresh & DECODED_REFRESH_DECODE)) m_lastExecutionDomainId = image->executionDomainId;
			goto dispatch_admit_word;

[[maybe_unused]] dispatch_decode:
			pageOffset = (nextPc & MAPPED_PAGE_BYTE_MASK) >> 2;
			refresh = decodedPage->refreshState[pageOffset];
dispatch_admit_word:
			decoded = &decodedPage->words[pageOffset];
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			[[maybe_unused]] bool rewritten = false;
#endif
			if constexpr (!Instrumented) canReuseFrame = true;
			if ((Instrumented ? (refresh & DECODED_REFRESH_DECODE) : refresh) != 0u) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				rewritten = (refresh & DECODED_REFRESH_DECODE) && decoded->width != 0u;
#endif
				PUBLISH_SCALAR_FRONTIER();
				if (!decodeInstruction(*frame, *decodedPage, pageOffset, nextPc, !Instrumented)) continue;
				m_lastExecutionDomainId = image->executionDomainId;
				if constexpr (!Instrumented) {
					canReuseFrame = !(decodedPage->refreshState[pageOffset] & DECODED_REFRESH_DECODE);
					publishedTop = registerTop = frame->readWindow(FrameField::Top);
				}
			}
			pc = nextPc;
			issuedEnd = pc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
			nextPc = issuedEnd;
			if constexpr (Instrumented) {
				m_currentInstructionPc = pc;
				lastPc = issuedEnd - INSTRUCTION_BYTES;
				frame->writeControl(FrameField::Pc, nextPc);
			} else scalarFrame = frame;
			uint8_t dispatchOp;
			if constexpr (Instrumented) {
				dispatchOp = decoded->dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)
					? decoded->dispatchOp : decoded->op;
			} else {
				dispatchOp = decoded->dispatchOp;
			}
			BMSX_TRACE_ONLY(traceScalarIssue();)
			instructionBudgetRemaining -= decoded->baseCycles;

#define FRAME (*frame)
#define IMAGE (*image)
#define REG(index) frame->registers.get(static_cast<size_t>(index))
#define EXTEND_TOP(extent) do { \
	if constexpr (Instrumented) FRAME.extendTop(extent); \
	else registerTop = std::max(registerTop, static_cast<int>(extent)); \
} while (0)
#define SET_REGISTER_FAST(index, valueExpr) do { \
	frame->registers.set(static_cast<size_t>(index), (valueExpr)); \
	EXTEND_TOP((index) + 1); \
} while (0)
#define SET_NEXT_PC(target) do { \
	if constexpr (Instrumented) FRAME.writeControl(FrameField::Pc, target); \
	else nextPc = (target); \
} while (0)
// A decoded skip changes the local PC, just like a taken JMP. Only an
// actual fetch of the skipped encoding needs a published frame for faults.
#define DISPATCH_SKIP_NEXT() do { \
	if constexpr (!Instrumented) { \
		if (canReuseFrame && (nextPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress) { \
			const u32 skipped = (nextPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES; \
			if (const u32 width = backedSkipWidth(*decodedPage, skipped)) { \
				nextPc += width * INSTRUCTION_BYTES; \
				DISPATCH_NEXT(); \
			} \
		} \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	skipNextInstruction(FRAME); \
	DISPATCH_CONTINUE(); \
} while (0)
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
// On fallthrough the comparison owns the paired JMP. A separate incoming
// edge to that same PC still requests an independent native entry.
#define COMPARISON_FALLTHROUGH() do { \
	if constexpr (!Instrumented) { \
		if ((nextPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress) { \
			const u32 word = (nextPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES; \
			if (!(decodedPage->refreshState[word] & DECODED_REFRESH_DECODE) \
				&& nativeComparisonPairsJump(decodedPage->words[word])) FRAME.compilationEntry = false; \
		} \
	} \
} while (0)
#else
#define COMPARISON_FALLTHROUGH() ((void)0)
#endif
#define DISPATCH_LABEL(name) case static_cast<uint8_t>(OpCode::name):
#define DISPATCH_CONTINUE() do { goto dispatch_continue; } while (0)
#define DISPATCH_NEXT() do { \
	if constexpr (!Instrumented) { \
		if (canReuseFrame && instructionBudgetRemaining > 0) { \
			if ((nextPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress) goto dispatch_decode; \
			PUBLISH_SCALAR_FRONTIER(); \
			goto dispatch_fetch; \
		} \
		PUBLISH_SCALAR_FRONTIER(); \
	} \
	goto dispatch_continue; \
} while (0)
#define DISPATCH_BLOCKED() do { return RunResult::Halted; } while (0)
#define DISPATCH_REBIND_FRAME() do { \
	goto dispatch_rebind_frame; \
} while (0)

dispatch_instruction:
			if (decoded->requiredSlots > frame->registers.size()) {
				if (dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)) goto dispatch_observe;
				if (decoded->c == static_cast<u8>(MemoryAccessKind::F64LE)) {
					switch (static_cast<OpCode>(decoded->op)) {
					case OpCode::LOAD_MEM: case OpCode::LOAD_MEM_D:
					case OpCode::STORE_MEM: case OpCode::STORE_MEM_D:
						instructionBudgetRemaining -= F64_ACCESS_EXTRA_CYCLES;
						break;
					default:
						break;
					}
				}
				throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			}
			if constexpr (Instrumented) {
				switch (dispatchOp) {
				case static_cast<u8>(DecodedDispatchOp::ReservedInstruction):
					PUBLISH_SCALAR_FRONTIER();
					enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					DISPATCH_CONTINUE();
				case static_cast<u8>(DecodedDispatchOp::Observe):
					goto dispatch_observe;
#define DISPATCH_INTERNAL(name) case static_cast<u8>(DecodedDispatchOp::name):
#include "machine/cpu/cpu_dispatch.inl"
#undef DISPATCH_INTERNAL
				}
			} else {
#if defined(__GNUC__) && !defined(_MSC_VER)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				goto *(*m_nativeTrace.dispatch)[dispatchOp];
dispatch_static:
				goto *(*m_nativeTrace.ordinary)[dispatchOp];
#else
				static void* const targets[] = {
#define OP(name) &&op_##name,
#include "spec/blua32/opcode_list.inl"
#include "machine/cpu/decoded_dispatch_list.inl"
#undef OP
				};
				static_assert(std::size(targets) == DECODED_DISPATCH_OP_COUNT);
				goto *targets[dispatchOp];
#endif
#pragma GCC diagnostic pop
#undef DISPATCH_LABEL
#define DISPATCH_LABEL(name) op_##name:
#define DISPATCH_INTERNAL(name) op_##name:
				{
#else
#define DISPATCH_INTERNAL(name) case static_cast<u8>(DecodedDispatchOp::name):
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				u8 handler = (*m_nativeTrace.dispatch)[dispatchOp];
				goto dispatch_switch;
dispatch_static:
				handler = dispatchOp;
dispatch_switch:
				switch (handler) {
#else
				switch (dispatchOp) {
#endif
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				DISPATCH_INTERNAL(NativeRecord)
dispatch_record:
					dispatchOp = recordNativeInstruction(FRAME, *decodedPage, pc, dispatchOp, registerTop);
					goto dispatch_static;
				DISPATCH_INTERNAL(NativeHotCall)
				DISPATCH_INTERNAL(NativeHotCallLoop)
				DISPATCH_INTERNAL(NativeHotLoop) {
					if (dispatchOp != u8(DecodedDispatchOp::NativeHotLoop) && FRAME.nativeCallEntry) {
						FRAME.nativeCallEntry = false;
						if (m_nativeHotCounts.tick(pc, NativeTraceEvent::Call)) {
							hotNativeRoot(FRAME, {decoded, pc, NativeTraceEvent::Call});
							if (m_nativeTrace.phase == NativeTraceRecording::Recording) {
								dispatchOp = decoded->dispatchOp;
								goto dispatch_record;
							}
						}
					}
					// The latch that starts a loop recording precedes its first lap.
					if (dispatchOp != u8(DecodedDispatchOp::NativeHotCall) && m_nativeHotCounts.tick(nextPc, NativeTraceEvent::Loop))
						hotNativeRoot(FRAME, {decoded, pc, NativeTraceEvent::Loop});
					dispatchOp = decoded->dispatchOp == u8(DecodedDispatchOp::NativeBlock) ? decoded->dispatchOp : decoded->op;
					goto dispatch_static;
				}
				DISPATCH_INTERNAL(NativeNoTrace)
					FRAME.nativeCallEntry = false;
					dispatchOp = decoded->op;
					goto dispatch_static;
				DISPATCH_INTERNAL(NativeWarm)
				DISPATCH_INTERNAL(NativeWarmBoundary) {
					// Writable or unverified mapped code retains physical-word admission.
					const bool entry = FRAME.compilationEntry;
					FRAME.compilationEntry = rewritten || dispatchOp == u8(DecodedDispatchOp::NativeWarmBoundary);
					dispatchOp = decoded->op;
					auto& visits = decodedPage->nativeVisits[pageOffset];
					if (visits < NATIVE_BLOCK_COMPILATION_THRESHOLD) ++visits;
					if (entry && visits == NATIVE_BLOCK_COMPILATION_THRESHOLD
						&& !(nativeState.replay && nativeState.replay->pc == pc && nativeState.replay->arithmetic)) {
						prepareNativeBlock(FRAME, *decodedPage, pc, m_executionBusSignals);
						BMSX_TRACE_ONLY(if (m_traceObserver) m_traceObserver->scalarPath(pc,
							decoded->dispatchOp == u8(DecodedDispatchOp::NativeBlock) ? "warm:published" : "warm:not-resident");)
						if (decoded->dispatchOp == u8(DecodedDispatchOp::NativeBlock)) dispatchOp = decoded->dispatchOp;
					}
					goto dispatch_static;
				}
				DISPATCH_INTERNAL(NativeBlock) {
					// The CPU thread owns code publication and source writes. With no
					// intervening guest instruction, this is the same published entry;
					// interrupt entry above cancels the retry before any handler runs.
					// An interior scalar continuation may already have run before
					// reaching the next native entry. Only bypass its exact PC.
					const bool replay = nativeState.replay && nativeState.replay->pending && nativeState.replay->pc == pc;
					if (replay) nativeState.replay->pending = false;
					else nativeState.replay.reset();
					if (replay || std::endian::native == std::endian::big || !m_heap.nativeGrantAllowed()) {
						FRAME.compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b);
						dispatchOp = decoded->op;
						goto dispatch_static;
					}
					nativeBlock = decodedPage->nativeBlocks->entry(pageOffset).get();
					// The first instruction was admitted and charged with positive
					// budget; the native grant takes over that accounting.
					nativeFirstDispatchCycles = decoded->baseCycles;
					goto dispatch_native_block;
				}
#endif
				DISPATCH_INTERNAL(ReservedInstruction)
					PUBLISH_SCALAR_FRONTIER();
					enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					DISPATCH_CONTINUE();
				DISPATCH_INTERNAL(Observe)
					goto dispatch_observe;
				DISPATCH_INTERNAL(FusedShlBxor)
				DISPATCH_INTERNAL(FusedShrBxor) {
					const int a = decoded->a;
					const int rkB = decoded->b;
					const int rkC = decoded->c;
					const Value& shiftLeftValue = readRK(IMAGE, frame->registers, rkB);
					const Value& shiftRightValue = readRK(IMAGE, frame->registers, rkC);
					const i32 shifted = dispatchOp == static_cast<u8>(DecodedDispatchOp::FusedShlBxor)
						? luaShiftLeft(integerOperand(shiftLeftValue), integerOperand(shiftRightValue))
						: luaShiftRight(integerOperand(shiftLeftValue), integerOperand(shiftRightValue));
					SET_REGISTER_FAST(
						a,
						valueInteger(shifted)
					);
					const u32 successorPc = nextPc;
					DecodedInstructionPage& successorPage = (successorPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress
						? *decodedPage : decodedPageForFrame(FRAME, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						canReuseFrame = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(
							FRAME,
							successorPage,
							successorOffset,
							successorPc,
							false
						)) {
							DISPATCH_CONTINUE();
						}
					}
					decoded = &successorPage.words[successorOffset];
					pc = successorPc;
					issuedEnd = pc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
					nextPc = issuedEnd;
					scalarFrame = frame;
					BMSX_TRACE_ONLY(traceScalarIssue();)
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > frame->registers.size()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					const Value& xorLeftValue = readRK(IMAGE, frame->registers, decoded->b);
					const Value& xorRightValue = readRK(IMAGE, frame->registers, decoded->c);
					const int32_t xorResult = static_cast<int32_t>(
						static_cast<u32>(integerOperand(xorLeftValue)) ^ static_cast<u32>(integerOperand(xorRightValue))
					);
					SET_REGISTER_FAST(
						decoded->a,
						valueInteger(xorResult)
					);
					DISPATCH_NEXT();
				}
				DISPATCH_INTERNAL(FusedAddShl) {
					const int a = decoded->a;
					const int rkB = decoded->b;
					const int rkC = decoded->c;
					const Value& addLeftValue = readRK(IMAGE, frame->registers, rkB);
					const Value& addRightValue = readRK(IMAGE, frame->registers, rkC);
					SET_REGISTER_FAST(
						a,
						valueAdd(addLeftValue, addRightValue)
					);
					const u32 successorPc = nextPc;
					DecodedInstructionPage& successorPage = (successorPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress
						? *decodedPage : decodedPageForFrame(FRAME, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						canReuseFrame = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(
							FRAME,
							successorPage,
							successorOffset,
							successorPc,
							false
						)) {
							DISPATCH_CONTINUE();
						}
					}
					decoded = &successorPage.words[successorOffset];
					pc = successorPc;
					issuedEnd = pc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
					nextPc = issuedEnd;
					scalarFrame = frame;
					BMSX_TRACE_ONLY(traceScalarIssue();)
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > frame->registers.size()) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
					const Value& shiftLeftValue = readRK(IMAGE, frame->registers, decoded->b);
					const Value& shiftRightValue = readRK(IMAGE, frame->registers, decoded->c);
					const i32 shifted = luaShiftLeft(integerOperand(shiftLeftValue), integerOperand(shiftRightValue));
					SET_REGISTER_FAST(
						decoded->a,
						valueInteger(shifted)
					);
					DISPATCH_NEXT();
				}
#include "machine/cpu/cpu_dispatch.inl"
#undef DISPATCH_INTERNAL
				}
			}
			goto dispatch_continue;

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
dispatch_native_block: {
				frame->nativeCallEntry = false;
				PUBLISH_SCALAR_FRONTIER();
				BMSX_TRACE_ONLY(traceGrant.at(NativeTraceTier::Native, pc, 0, instructionBudgetRemaining + nativeFirstDispatchCycles);
					nativeState.witness = {};)
				nativeState.enterFrame(*frame, instructionBudgetRemaining + nativeFirstDispatchCycles);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				const int nativeStartBudget = nativeState.state.remainingCycles;
#endif
				if (const auto* busExit = nativeBlock->execute(nativeState))
					dispatchNativeExit(&nativeState, busExit);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				// Helpers publish the authoritative CPU grant before returning or
				// reporting an error; the native state's copy can then be stale.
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

dispatch_rebind_frame:
			if constexpr (Instrumented) goto dispatch_continue;
			if (canReuseFrame && instructionBudgetRemaining > 0 && !m_heap.finalMarkPending()) {
				if (static_cast<int>(thread.frameDepth()) <= targetDepth) return RunResult::Halted;
				// A pure frame transition can activate the depth-sensitive HALT latch.
				if (m_haltedUntilIrqThreadAddress == m_activeThread->address
					&& m_haltedUntilIrqFrameDepth == static_cast<int>(thread.frameDepth())) return RunResult::Halted;
				frame = thread.currentFrame;
				image = frame->executionImage;
				if (!image) goto dispatch_continue;
				if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				pc = frame->readControl(FrameField::Pc);
				// A function record can supply a raw unaligned code address. Leave
				// its address exception to the ordinary instruction-fetch boundary.
				if ((pc & (INSTRUCTION_BYTES - 1u)) == 0u) {
					pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
					decodedPage = &decodedPageForFrame(FRAME, pc);
					if (decodedPage->nativeBlocks && m_nativeTrace.phase != NativeTraceRecording::Recording) {
						nativeBlock = decodedPage->nativeBlocks->entry((pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES).get();
						if (nativeBlock && std::endian::native == std::endian::little) {
							nativeFirstDispatchCycles = 0;
							goto dispatch_native_block;
						}
					}
					// The receiving frame and its aligned fetch page are already
					// bound, even when this entry has no native body.
					publishedTop = registerTop = FRAME.readWindow(FrameField::Top);
					goto dispatch_bound_page;
				}
#endif
				goto dispatch_fetch;
			}
			goto dispatch_continue;

dispatch_observe:
			PUBLISH_SCALAR_FRONTIER();
			canReuseFrame = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			FRAME.compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b);
#endif
			// Observation precedes the original instruction's charge.
			instructionBudgetRemaining += decoded->baseCycles;
			m_instructionObserver.observe(m_instructionObserver.context, image->executionDomainId, pc, frame->registers);
			RESUME_SCALAR_FRONTIER();
			dispatchOp = decoded->op;
			BMSX_TRACE_ONLY(traceScalarIssue();)
			instructionBudgetRemaining -= decoded->baseCycles;
			goto dispatch_instruction;

dispatch_continue:
#undef DISPATCH_BLOCKED
#undef DISPATCH_REBIND_FRAME
#undef DISPATCH_NEXT
#undef DISPATCH_CONTINUE
#undef DISPATCH_LABEL
#undef DISPATCH_SKIP_NEXT
#undef COMPARISON_FALLTHROUGH
#undef SET_NEXT_PC
#undef SET_REGISTER_FAST
#undef EXTEND_TOP
#undef REG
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
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			nativeState.replay.reset();
#endif
			deliverLuaFault(error.reason, m_luaFaultErrorValues[error.reason]);
		} catch (...) {
			PUBLISH_SCALAR_FRONTIER();
			throw;
		}
	}
}

#undef RESUME_SCALAR_FRONTIER
#undef PUBLISH_SCALAR_FRONTIER
#undef OBSERVE_SCALAR_ARITHMETIC

RunResult CPU::runUntilDepth(int targetDepth, int instructionBudget, u32 target, CpuRunKind kind) {
	if (allocationParked()) {
		instructionBudgetRemaining = instructionBudget;
		return RunResult::ParkedAllocation;
	}
	m_runKind = kind;
	ScopeExit endGrant([this] { m_runKind = CpuRunKind::Idle; });
	if (m_unpublishedRomMask != 0u)
		throw BMSX_RUNTIME_ERROR("Installed ROM must be published before CPU execution.");
	if (target == 0u) target = m_rootView.address;
	for (;;) {
		const RunResult result = m_runUntilDepthEntry(*this, m_activeThread->address == target ? targetDepth : 0, instructionBudget);
		if ((m_runSignals & RunThreadSwitch) == 0u) return result;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
		m_runSignals &= ~(RunThreadSwitch | RunYield);
		instructionBudget = instructionBudgetRemaining;
		if (instructionBudget <= 0) return RunResult::Yielded;
	}
}

RunResult CPU::runUntilDepthNormal(CPU& cpu, int targetDepth, int instructionBudget) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	cpu.synchronizeNativeHistoryWrites();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	cpu.publishNativeCompilation();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	cpu.serviceNativeDemand();
#endif
	return cpu.runLoop<false>(targetDepth, instructionBudget);
}

RunResult CPU::runUntilDepthInstrumented(CPU& cpu, int targetDepth, int instructionBudget) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (cpu.m_nativeTrace.phase == NativeTraceRecording::Recording) cpu.m_nativeTrace.cancel();
#endif
	return cpu.runLoop<true>(targetDepth, instructionBudget);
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
	for (auto& image : m_executionImagesByDomain) {
		if (!image) continue;
		for (const auto& entry : image->decodedPages.entries()) {
			auto& page = entry->page;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			page.retireNativeBlocks();
#endif
			page.refreshState.fill(DECODED_REFRESH_DECODE);
		}
	}
}

void CPU::setExecutionHook(ExecutionHookBinding binding) {
	m_executionHookBinding = binding;
	m_runUntilDepthEntry = binding.hook == nullptr
		? &CPU::runUntilDepthNormal
		: &CPU::runUntilDepthInstrumented;
}

void CPU::unwindToDepth(int targetDepth) {
	const int count = static_cast<int>(m_activeThread->frameDepth()) - targetDepth;
	if (count > 0) {
		abortStalledMemoryWrite();
		m_activeThread->closeFrameUpvalues(targetDepth);
		for (int n = count; n; --n) m_activeThread->leaveFrame();
		resumeFrameBank();
	}
	u32 depth = m_activeThread->protectedDepth();
	while (depth > 0 && m_activeThread->protectedWord(depth - 1, ProtectedField::Caller) >= m_activeThread->frameDepth()) --depth;
	m_activeThread->setProtectedDepth(depth);
}

void CPU::collectHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	m_heap.collect(root0, root1, root2, growingThread);
}

size_t CPU::stepHeap(Value root0, Value root1, Value root2, u32 growingThread) {
	return m_heap.step(root0, root1, root2, growingThread);
}

ExecutionDomainId CPU::readFrameExecutionDomain(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->savedExecutionBank();
}

ExecutionDomainId CPU::readLastExecutionDomain() const {
	return m_lastExecutionDomainId;
}

u32 CPU::readCurrentInstructionPc() const {
	return m_currentInstructionPc;
}

u32 CPU::readFrameFunctionAddress(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->readControl(FrameField::Function);
}

u32 CPU::readFramePc(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->readControl(FrameField::Pc);
}

u32 CPU::readFrameCallSitePc(int childFrameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(childFrameIndex))->readControl(FrameField::CallSite);
}

bool CPU::completionCallPending() const {
	const u32 thread = m_completionThreadAddress;
	const auto layout = ThreadRecord::storageLayout(m_memory, thread);
	for (u32 depth = ThreadRecord::count(m_memory, thread, ThreadField::FrameDepth); depth != 0u; --depth) {
		const u32 flags = m_memory.readRamRecordWord(layout.frameAddress(depth - 1u) + static_cast<u32>(FrameField::Flags));
		if ((flags & FRAME_COMPLETION) != 0u) return true;
	}
	return false;
}

bool CPU::readFrameReturnsToCompletionLatch(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->hasControlFlag(FRAME_COMPLETION);
}

void CPU::abortCompletionCall(int frameIndex) {
	unwindToDepth(frameIndex);
	m_completionValues.clear(0, m_completionValueCount); m_completionValueCount = 0;
}

auto CPU::readCompletionValues() const -> ConstValueSpan {
	return m_completionValues.view().subspan(0, m_completionValueCount);
}

bool CPU::isExceptionFrame(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->hasControlFlag(FRAME_EXCEPTION);
}

// Frame depth reached after all currently active exception roots return.
int CPU::readExceptionReturnFrameDepth() const {
	const CallFrame* frame = m_activeThread->firstFrame;
	for (size_t frameIndex = 0; frameIndex < m_activeThread->frameDepth(); ++frameIndex, frame = frame->next) {
		if (frame->hasControlFlag(FRAME_EXCEPTION)) return static_cast<int>(frameIndex);
	}
	return -1;
}

bool CPU::isNonMaskableExceptionFrame(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->hasControlFlag(FRAME_NMI);
}

int CPU::getFrameRegisterCount(int frameIndex) const {
	return m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex))->readWindow(FrameField::Top);
}

Value CPU::readFrameRegister(int frameIndex, int registerIndex) const {
	const CallFrame& frame = *m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex));
	return frame.registers.get(static_cast<size_t>(registerIndex));
}

int CPU::getFrameUpvalueCount(int frameIndex) const {
	const CallFrame& frame = *m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex));
	return static_cast<int>(frame.captureCount());
}

Value CPU::readFrameUpvalue(int frameIndex, int upvalueIndex) const {
	const CallFrame& frame = *m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex));
	return Upvalue::load(m_memory, frame.captureAddress(static_cast<u32>(upvalueIndex)));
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
	if (!image.admitsFunctionPc(functionAddress, pc)
		|| !readFunctionRecord(image, functionAddress, executionBusSignalsForDomain(executionDomainId)))
		throw BMSX_RUNTIME_ERROR("Frame execution must enter an instruction of its published function.");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// An editor/host redirection is not an edge taken by the guest.
	if (m_nativeTrace.phase == NativeTraceRecording::Recording) m_nativeTrace.cancel();
#endif
	const Blua32FunctionRecordLatch& functionRecord = m_functionRecordLatch;
	const auto prototype = decodePrototype(functionRecord);
	const u32 registerCount = prototype.entry.registerCapacity();
	if (registerCount > MAX_THREAD_VALUE_SLOTS) throw LuaOutOfMemorySignal{};
	CallFrame& frame = *m_activeThread->frameAtDepth(static_cast<size_t>(frameIndex));
	if (&frame == m_activeThread->currentFrame) abortStalledMemoryWrite();
	if (registerCount > static_cast<u32>(frame.stackCapacity())) {
		ensureRegisterCapacity(frame, static_cast<int>(registerCount) - 1);
	}
	if ((functionRecord.flags & BLUA32_FUNCTION_STATIC) != 0u
		&& functionRecord.upvalueCount == 0u) {
		frame.writeControl(FrameField::Closure, staticClosureForRecord(prototype));
	} else {
		const u32 count = frame.captureCount();
		u32 replacement = allocateClosure(prototype, count, false);
		for (u32 index = 0; index < count; ++index)
			ClosureRecord::setCaptureAddress(m_memory, replacement, index, frame.captureAddress(index));
		frame.writeControl(FrameField::Closure, replacement);
	}
	frame.writeControl(FrameField::Function, functionRecord.address);
	frame.executionImage = functionRecord.image;
	frame.saveExecutionBank(executionDomainId);
	if (&frame == m_activeThread->currentFrame) latchActiveExecutionImage(executionDomainId, frame.executionImage);
	frame.decodedPage = nullptr;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	frame.nativeContinuationCells = {};
	frame.nativeCallEntry = pc == prototype.entry.codeAddress;
#endif
	frame.compilationEntry = true;
	frame.writeControl(FrameField::Pc, pc);
}

void CPU::writeFrameCallSitePc(int childFrameIndex, u32 pc) {
	m_activeThread->frameAtDepth(static_cast<size_t>(childFrameIndex))->writeControl(FrameField::CallSite, pc);
}

u32 CPU::createClosure(CallFrame& frame) {
	const auto& record = m_functionRecordLatch;
	const u32 count = record.upvalueCount;
	if (count == 0u) {
		const auto prototype = decodePrototype(record);
		return (record.flags & BLUA32_FUNCTION_STATIC) ? staticClosureForRecord(prototype) : allocateClosure(prototype, 0, false);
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

CPU::ClosureActivation CPU::resolveClosureActivation(u32 closure) {
	const ClosureRecord::BindingFlags binding{m_memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS)};
	auto* image = executionImageForDomain(binding.domain());
	const u32 prototype = m_memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);
	if (binding.latched()) return {image, {prototype, ClosureRecord::readLatchedEntry(m_memory, closure)}};
	const auto* rom = image->bindRomFunction(m_memory, prototype);
	// No ROM driver: the sampled entry words are zero.
	return {image, {prototype, rom ? rom->entry : FunctionEntry{}}};
}

CallFrame* CPU::pushFrame(CallFrame& caller, u32 closure, int argBase, int argCount,
	CallResultPlacement result, u32 callSitePc) {
	const auto [image, functionRecord] = resolveClosureActivation(closure);
	const int callerArgBase = caller.stackBase() + argBase;
	const bool sharedStack = caller.thread == m_activeThread;
	const int argumentBase = sharedStack ? callerArgBase : m_activeThread->stackTop();
	const auto admitted = ArgumentPlacement::forEntry(argumentBase, argCount, functionRecord.entry);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	auto* frame = m_activeThread->acquireFrame();
	m_activeThread->reserveFrame(placement.stackEnd(), valueClosure(closure));
	frame->executionImage = image;
	frame->initializeControl({
		functionRecord.functionAddress, functionRecord.entry.codeAddress, callSitePc,
		frameBankWord(image->executionDomainId),
		placement.varargBase, placement.varargCount, result, placement.top(),
		closure, placement.stackBase, static_cast<int>(placement.capacity),
	});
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
	m_activeThread->setStackTop(static_cast<int>(placement.stackEnd()));
	m_activeThread->enterFrame(frame);
	latchActiveExecutionImage(image->executionDomainId, frame->executionImage);
	return frame;
}

CallFrame* CPU::pushFrame(u32 closure, BuiltinArgsView args,
	CallResultPlacement result, u32 flags, std::optional<u32> callSitePc) {
	const auto [image, functionRecord] = resolveClosureActivation(closure);
	const size_t argCount = args.size();
	auto* frame = m_activeThread->acquireFrame();
	const int argumentBase = m_activeThread->stackTop();
	const auto admitted = ArgumentPlacement::forEntry(argumentBase, static_cast<int>(argCount), functionRecord.entry);
	if (!admitted) throw LuaOutOfMemorySignal{};
	const auto& placement = *admitted;
	m_activeThread->reserveFrame(placement.stackEnd(), valueClosure(closure), (flags & FRAME_EXCEPTION) != 0u);
	frame->executionImage = image;
	frame->initializeControl({
		functionRecord.functionAddress, functionRecord.entry.codeAddress, callSitePc.value_or(functionRecord.entry.codeAddress),
		frameBankWord(image->executionDomainId) | flags,
		placement.varargBase, placement.varargCount, result, placement.top(),
		closure, placement.stackBase, static_cast<int>(placement.capacity),
	});
	const auto [copied, padded] = placement.formals;
	for (int i = 0; i < copied; ++i) frame->registers.set(i, args[i]);
	frame->registers.clear(copied, padded);
	for (int i = 0; i < placement.varargCount; ++i)
		m_activeThread->stack.set(placement.varargBase + i, args[placement.top() + i]);
	m_activeThread->setStackTop(static_cast<int>(placement.stackEnd()));
	m_activeThread->enterFrame(frame);
	latchActiveExecutionImage(image->executionDomainId, frame->executionImage);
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
	const int nextTop = index + 1;
	if (nextTop > frame.readWindow(FrameField::Top)) {
		frame.setTop(nextTop);
	}
}

ValueSpan& CPU::ensureRegisterCapacity(CallFrame& frame, int index, Value root) {
	if (index < frame.stackCapacity()) {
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
		while (m_activeThread->currentFrame) m_activeThread->leaveFrame();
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
	heap.markThread(m_haltedUntilIrqThreadAddress);
}

// end repeated-sequence-acceptable

} // namespace bmsx
