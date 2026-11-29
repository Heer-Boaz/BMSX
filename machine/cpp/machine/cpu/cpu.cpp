#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"

#include <bit>
#include "machine/cpu/value_arithmetic.h"
#include "machine/cpu/value_comparison.h"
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
#include "spec/blua32/image_format.h"
#include "machine/memory/memory.h"
#include "machine/scheduler/device.h"
#include <algorithm>
#include <cctype>
#include <stdexcept>
#include <unordered_set>

namespace bmsx {

// start repeated-sequence-acceptable -- CPU interpreter hot paths keep duplicated opcode/register statements inline.

namespace {

} // namespace

CPU::CPU(
	Memory& memory,
	IrqController& irqController,
	ExecutionAddressSpace& executionAddressSpace
)
	: m_memory(memory)
	, m_irqController(irqController)
	, m_executionAddressSpace(executionAddressSpace)
	, m_stringPool(memory) {
	m_memory.setRamBusEnd(DYNAMIC_RAM_BASE);
	m_cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;

	m_memory.attachMappedPageInvalidator(*this);
}

static_assert(CPU_RESET_BANK_ADDRESS + THREAD_HEAP_BYTES == CPU_RESET_BANK_END);
static_assert(CPU_FIXED_FRAME_ADDRESS + CPU_FIXED_FRAME_COUNT * FRAME_CONTROL_BYTES <= CPU_FIXED_VALUE_ADDRESS);
static_assert(CPU_FIXED_VALUE_ADDRESS + CPU_FIXED_VALUE_COUNT * THREAD_STACK_SLOT_BYTES == CPU_FIXED_VALUE_END);

bool CPU::selectBacking(u32 address, u32 capacity, u32 basis) {
	const u64 end = address + static_cast<u64>(capacity) * THREAD_STACK_SLOT_BYTES;
	if ((address & 3u) || basis > capacity || end > RAM_BASE + m_memory.ramByteCount()
		|| address < m_memory.ramBusEnd()) {
		hardHalt();
		return false;
	}
	m_cop0Words[COP0_BACKING] = address;
	m_cop0Words[COP0_CAPACITY] = capacity;
	m_registerBase = basis;
	const u32 offset = address - RAM_BASE;
	m_backingSlots = ValueSpan(m_memory, offset, offset + capacity * 4u, capacity);
	m_registers = m_backingSlots.subspan(basis, capacity - basis);
	return true;
}

CPU::~CPU() {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	m_nativeCompilerWorker.reset();
#endif
	m_memory.detachMappedPageInvalidator();
}



void CPU::reset() {
	if (fixedInterruptDefersReset()) throw BMSX_RUNTIME_ERROR("System IRQ must retire before reset.");
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	const Blua32ExecutionBoot systemBoot =
		m_executionAddressSpace.resolveSystemDomain();
	const u32 systemResetFunctionAddress = systemBoot.startupFunctionAddress;
	const u32 systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
	m_exceptionActive = false;
	m_haltedUntilIrq = false;
	m_interruptEventPending = false;
	m_runSignals = 0u;
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
	m_cop0Words[COP0_CAUSE] = 0u;
	m_cop0Words[COP0_EPC] = 0u;
	m_cop0Words[COP0_BAD_ADDRESS] = 0u;
	m_cop0Words[COP0_SVC_OPERANDS] = 0u;
	m_cop0Words[COP0_WINDOW_REQUEST] = 0u;
	m_cop0Words[COP0_STRING_INDEX_TABLE] = 0u;
	m_cop0Words[COP0_EDOMAIN] = 0u;
	m_cop0Words[COP0_EBASIS] = 0u;
	m_cop0Words[COP0_EBACKING] = 0u;
	m_cop0Words[COP0_ECAPACITY] = 0u;
	m_cop0Words[COP0_XBACKING] = CPU_EXCEPTION_VALUE_ADDRESS;
	m_cop0Words[COP0_XCAPACITY] = CPU_EXCEPTION_VALUE_COUNT;
	m_nmiReturnCauseWord = 0u;
	m_nmiReturnEpcWord = 0u;
	m_nmiReturnBadAddressWord = 0u;
	m_nmiReturnExceptionDomainWord = 0u;
	m_memory.clearMappedPageWriteWatches();
	m_nmiActive = false;
	m_cop0Words[COP0_IRQ_VECTOR] = 0u;
	if (!selectBacking(CPU_FIXED_VALUE_ADDRESS, CPU_FIXED_VALUE_COUNT, 0u)) return;
	for (auto& image : m_executionImagesByDomain) image.reset();
	m_unpublishedRomMask = 0u;
	std::unique_ptr<Blua32ExecutionImage> activatedSystemImage =
		activateExecutionImage(systemBoot, ExecutionImageUpdate::Select);
	m_systemImage = activatedSystemImage.get();
	m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)] =
		std::move(activatedSystemImage);
	m_cop0Words[COP0_SYSTEM_VECTOR] = systemExceptionFunctionAddress;
	latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, m_systemImage);
	if (!readFunctionRecord(*m_systemImage, systemResetFunctionAddress, executionBusSignalsForDomain(SYSTEM_EXECUTION_DOMAIN_ID))) {
		hardHalt();
		return;
	}
	m_pc = m_functionRecordLatch.codeAddress;
}

void CPU::decodeConstantPool(Blua32ExecutionImage& image, Span<const u8> records) {
	auto& storage = image.decodedConstants;
	ValueSpan constPool(storage.words(), storage.tags(), storage.capacity());
	const auto executionDomainId = image.executionDomainId;
	for (size_t index = 0; index < constPool.size(); ++index) {
		const u8* record = records.data() + index * BLUA32_CONSTANT_RECORD_SIZE;
		switch (static_cast<Blua32ConstantTag>(
			readLE32(record + BLUA32_CONSTANT_TAG_OFFSET)
		)) {
			case Blua32ConstantTag::Nil:
				constPool.set(index, valueNil());
				break;
			case Blua32ConstantTag::False:
				constPool.set(index, valueBool(false));
				break;
			case Blua32ConstantTag::True:
				constPool.set(index, valueBool(true));
				break;
			case Blua32ConstantTag::Integer:
				constPool.set(index, valueInteger(static_cast<i32>(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET))));
				break;
			case Blua32ConstantTag::Float:
				constPool.set(index, valueFloatBits(readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET)));
				break;
			case Blua32ConstantTag::CodeFunction: {
				const u32 address = readLE32(record + BLUA32_CONSTANT_PAYLOAD_OFFSET);
				const auto domain = address < CART_ROM_BASE ? SYSTEM_EXECUTION_DOMAIN_ID : executionDomainId;
				constPool.set(index, valueFromTag(ValueTag::CodeFunction, codeFunctionWord(address, domain)));
				break;
			}
			case Blua32ConstantTag::String:
				storage.tags()[index] = static_cast<u8>(ValueTag::String);
				image.constantStringSlots.push_back(static_cast<u32>(index));
				break;
			default:
				throw BMSX_RUNTIME_ERROR("BLua32 constant tag is invalid.");
		}
	}
}

void CPU::bindConstantStrings(Blua32ExecutionImage& image, u32 stringBinding) {
	auto& storage = image.decodedConstants;
	if (stringBinding == 0u) {
		for (const u32 index : image.constantStringSlots) {
			storage.tags()[index] = static_cast<u8>(ValueTag::UnboundStringLiteral);
			storage.words()[index] = 0u;
		}
	} else {
		for (const u32 index : image.constantStringSlots) {
			storage.tags()[index] = static_cast<u8>(ValueTag::String);
			storage.words()[index] = m_memory.readRamRecordWord(stringBinding);
			stringBinding += sizeof(u32);
		}
	}
	image.constPool = ConstValueSpan(storage.words(), storage.tags(), storage.capacity());
}

std::unique_ptr<Blua32ExecutionImage> CPU::activateExecutionImage(
	Blua32ExecutionBoot executionBoot, ExecutionImageUpdate update
) {
	const ExecutionDomainId executionDomainId = executionBoot.executionDomainId;
	auto image = std::make_unique<Blua32ExecutionImage>();
	image->executionDomainId = executionDomainId;
	image->irqFunctionAddress = executionBoot.irqFunctionAddress;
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
	if (constantCount > CART_ROM_SIZE / BLUA32_CONSTANT_RECORD_SIZE)
		throw BMSX_RUNTIME_ERROR("BLua32 constant table exceeds the ROM address window.");
	Span<const u8> records;
	if (constantCount != 0u)
		m_executionAddressSpace.bindReadOnlyView(executionDomainId, constantTableAddress,
			constantCount * BLUA32_CONSTANT_RECORD_SIZE, records);
	auto* previous = m_executionImagesByDomain[static_cast<size_t>(executionDomainId + 1)].get();
	const bool reuseConstants = update == ExecutionImageUpdate::Restore && constantCount != 0u && previous
		&& previous->constantSource.data() == records.data() && previous->constantSource.size() == records.size();
	u32 stringCount = 0;
	if (reuseConstants) {
		stringCount = static_cast<u32>(previous->constantStringSlots.size());
	} else {
		for (u32 i = 0; i < constantCount; ++i)
			stringCount += readLE32(records.data() + i * BLUA32_CONSTANT_RECORD_SIZE + BLUA32_CONSTANT_TAG_OFFSET)
				== static_cast<u32>(Blua32ConstantTag::String);
	}
	if (stringCount > MAIN_RAM_SIZE / sizeof(u32))
		throw BMSX_RUNTIME_ERROR("BLua32 image bank extents exceed main RAM.");
	const u32 binding = executionImageBindingOffset(executionDomainId);
	u32 strings = 0u;
	if (update == ExecutionImageUpdate::UseInstalled) {
		if (stringCount != 0u) {
			strings = m_memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
			if (strings == 0u) return nullptr;
		}
	} else if (update == ExecutionImageUpdate::Restore) {
		strings = m_memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
	}
	image->romFunctions = Blua32RomFunctionDirectory::read(m_memory, executionDomainId, header);
	image->constantSource = records;
	if (reuseConstants) {
		image->decodedConstants = std::move(previous->decodedConstants);
		image->constantStringSlots = std::move(previous->constantStringSlots);
	} else {
		image->decodedConstants.resize(constantCount);
		image->constantStringSlots.reserve(stringCount);
		decodeConstantPool(*image, records);
	}
	bindConstantStrings(*image, strings);
	return image;
}

Blua32ExecutionImage* CPU::executionImageForDomain(ExecutionDomainId executionDomainId) {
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
		activateExecutionImage(*executionBoot, ExecutionImageUpdate::UseInstalled);
	Blua32ExecutionImage* activatedImage = image.get();
	m_executionImagesByDomain[imageIndex] = std::move(image);
	return activatedImage;
}

MappedBusSignals CPU::executionBusSignalsForDomain(ExecutionDomainId executionDomainId) {
	return executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID
		? MAPPED_BUS_MASTER_CPU
		: mappedBusSignalsForCartridgeSlot(static_cast<u32>(executionDomainId));
}

Blua32ExecutionImage* CPU::instructionImage(u32 pc) const {
	// A raw branch changes the instruction source, not the activation's
	// cartridge selection or authority.
	return pc - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE ? m_systemImage : m_activeExecutionImage;
}

void CPU::latchActiveExecutionImage(ExecutionDomainId domain, Blua32ExecutionImage* image) {
	m_decodedPage = nullptr;
	m_compilationEntry = true;
	m_activeExecutionDomainId = domain;
	m_activeExecutionImage = image;
	m_executionBusSignals = executionBusSignalsForDomain(domain);
}



void CPU::replaceExecutionImage(Blua32ExecutionBoot executionBoot) {
	if (fixedInterruptActive()) throw BMSX_RUNTIME_ERROR("Fixed execution must retire before replacing code execution.");
	std::unique_ptr<Blua32ExecutionImage>& imageEntry = m_executionImagesByDomain[
		static_cast<size_t>(executionBoot.executionDomainId + 1)
	];
	std::unique_ptr<Blua32ExecutionImage> image =
		activateExecutionImage(executionBoot, ExecutionImageUpdate::UseInstalled);
	if (!image) throw BMSX_RUNTIME_ERROR("Replacement image requires an installed operand binding.");
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	Blua32ExecutionImage* activatedImage = image.get();
	imageEntry = std::move(image);
	m_unpublishedRomMask &= ~executionDomainBit(activatedImage->executionDomainId);
	if (activatedImage->executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID) {
		m_systemImage = activatedImage;
	}
	m_decodedPage = nullptr;
	if (m_activeExecutionDomainId == activatedImage->executionDomainId) {
		latchActiveExecutionImage(m_activeExecutionDomainId, activatedImage);
	}
}

bool CPU::isExecutionDomainResident(ExecutionDomainId executionDomainId) const {
	return m_executionImagesByDomain[
		static_cast<size_t>(executionDomainId + 1)
	] != nullptr;
}

void CPU::invalidateDecodedWords(u64 key, u32 firstWord, u32 endWord) {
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
					&& (!decodedPage.nativeBlocks || !decodedPage.nativeBlocks->entries[index])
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
	const bool romReplaced = (address == SYSTEM_ROM_BASE && end == SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)
		|| (address == CART_ROM_BASE && end == CART_ROM_END);
	if (romReplaced) {
		const u32 index = mappedPageDomainIndex(firstKey);
		const auto& resident = m_executionImagesByDomain[index];
		if (resident && !resident->romFunctions.mappedCode)
			m_unpublishedRomMask |= executionDomainBit(resident->executionDomainId);
	}
	const u64 invalidationStart = firstKey >= MAPPED_PAGE_BYTE_SIZE
		? firstKey - MAPPED_PAGE_BYTE_SIZE
		: 0u;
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
		// Literal records can come from a different ROM than the image.
		// Remount invalidates the reuse key, not the latched values.
		if (romReplaced) image->constantSource = {};
		const auto rebindPages = [&](DecodedPageDirectory& directory) {
			for (const auto& entry : directory.entries()) {
				auto& [key, page] = *entry;
				if (key < invalidationStart || key >= endKey) continue;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				page.retireNativeBlocks();
#endif
				// The physical mapping has already changed. Rebind in place:
				// suspended frames and native links retain the page itself.
				m_memory.bindMappedPage(static_cast<u32>(key),
					mappedBusSignalsForCartridgeSlot(mappedPageDomainIndex(key) == 2u) | MAPPED_BUS_INSTRUCTION_FETCH,
					page.mapping);
				page.refreshState.fill(DECODED_REFRESH_DECODE);
			}
		};
		rebindPages(image->decodedPages);
	}
}

DecodedInstructionPage& CPU::pageForPc(Blua32ExecutionImage& image, u32 pc) {
	const u32 pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
	// Banked keys always carry a nonzero high lane. An address-only hit
	// therefore needs no cartridge selection, even across a socket switch.
	if (m_decodedPage && m_decodedPage->mapping.key == pageAddress) return *m_decodedPage;
	const auto slot = m_memory.cartridgeController().selectedSlot(m_executionBusSignals);
	const u64 key = mappedPageAddressKey(pageAddress, slot);
	if (m_decodedPage && m_decodedPage->mapping.key == key) {
		return *m_decodedPage;
	}
	auto& directory = image.decodedPages;
	auto* page = directory.find(key);
	if (!page) {
		MappedPageBinding binding;
		m_memory.bindMappedPage(pageAddress, mappedBusSignalsForCartridgeSlot(slot) | MAPPED_BUS_INSTRUCTION_FETCH, binding);
		page = &directory.bind(binding);
	}
	m_decodedPage = page;
	m_compilationEntry = true;
	return *page;
}


// A zero width requires an architectural fetch (including any WIDE body fault).
static inline u32 backedSkipWidth(const DecodedInstructionPage& page, u32 offset) {
	if (!(page.refreshState[offset] & DECODED_REFRESH_DECODE)) return page.words[offset].width;
	if (!page.mapping.readBytes) return 0;
	const u32 head = readLE32(page.mapping.readBytes + offset * INSTRUCTION_BYTES);
	if (instructionOpcode(head) != static_cast<u8>(OpCode::WIDE)) return 1;
	return offset + 1u < DECODED_PAGE_WORDS ? 2u : 0u;
}

void CPU::skipNextInstruction() {
	const u32 pc = m_pc;
	auto& image = *instructionImage(pc);
	DecodedInstructionPage& page = pageForPc(image, pc);
	const u32 offset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
	u32 width = backedSkipWidth(page, offset);
	if (!width) {
		// Preserve mapped fetch effects and cross-page WIDE body faults.
		if (!decodeInstruction(image, page, offset, pc, false)) return;
		width = page.words[offset].width;
	}
	m_pc = pc + width * INSTRUCTION_BYTES;
}

bool CPU::readFunctionRecord(
	Blua32ExecutionImage& image,
	u32 address,
	MappedBusSignals busSignals
) {
	m_functionRecordLatch.image = &image;
	m_functionRecordLatch.address = address;
	if (!image.romFunctions.mappedCode) {
		if (m_unpublishedRomMask & executionDomainBit(image.executionDomainId)) return false;
		if (const auto* version = image.romFunctions.find(address)) {
			m_functionRecordLatch.codeAddress = version->codeAddress;
			m_functionRecordLatch.maxStack = version->maxStack;

			return true;
		}
		if (address - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE || address - CART_ROM_BASE < CART_ROM_SIZE) return false;
	}
	Span<const u8> view;
	if (m_memory.bindMappedReadView(address, BLUA32_FUNCTION_RECORD_SIZE, busSignals, view)) {
		const u8* record = view.data();
		m_functionRecordLatch.codeAddress = readLE32(
			record + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET
		);
		m_functionRecordLatch.maxStack = readLE32(
			record + BLUA32_FUNCTION_MAX_STACK_OFFSET
		);

		return image.admitsFunctionPc(address, m_functionRecordLatch.codeAddress);
	}
	const u32 faultSequence = m_memory.readBusFaultSequence();
	m_functionRecordLatch.codeAddress = m_memory.readMappedBusU32LE(
		address + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
		busSignals
	);
	m_functionRecordLatch.maxStack = m_memory.readMappedBusU32LE(
		address + BLUA32_FUNCTION_MAX_STACK_OFFSET,
		busSignals
	);

	return m_memory.readBusFaultSequence() == faultSequence
		&& image.admitsFunctionPc(address, m_functionRecordLatch.codeAddress);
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

void CPU::selectRamEnd(u32 address) {
	if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
		|| m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
		enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	const u32 end = address & ~(HEAP_PAGE_SIZE - 1u);
	if (end < DYNAMIC_RAM_BASE || end > RAM_BASE + m_memory.ramByteCount() - RUNTIME_MANAGEMENT_SIZE) {
		enterSynchronousAddressException(CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return;
	}
	m_memory.setRamBusEnd(end);
	requestYield();
}

void CPU::installSystemVector(u32 address, int field) {
	// A cartridge exception frame executes in supervisor mode but cannot
	// reprogram the System exception vector.
	if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
		|| m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
		enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	const auto& directory = m_systemImage->romFunctions;
	const auto* version = directory.mappedCode ? nullptr : directory.find(address);
	if (!version || version->codeAddress >= version->endPc) {
		enterSynchronousAddressException((address & 3u) != 0u
			? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, address);
		return;
	}
	m_cop0Words[field] = address;
}

CpuRuntimeState CPU::captureRuntimeState() const {
	CpuRuntimeState state;
	state.registerBacking = m_cop0Words[COP0_BACKING];
	state.registerCapacity = m_cop0Words[COP0_CAPACITY];
	state.registerBase = m_registerBase;
	state.nmiActive = m_nmiActive;
	state.executionCartridgeSlot = m_activeExecutionDomainId;
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if (m_executionImagesByDomain[index]) {
			state.executionResidencyMask |= 1u << index;
		}
	}
	state.hardHalted = (m_runSignals & RunHardHalted) != 0u;
	state.lastExecutionDomainId = m_lastExecutionDomainId;
	state.pc = m_pc;
	state.lastPc = lastPc;
	state.haltedUntilIrq = m_haltedUntilIrq;
	state.exceptionActive = m_exceptionActive;
	state.interruptEventPending = m_interruptEventPending;
	state.memoryWriteBlocked = (m_runSignals & RunMemoryBlocked) != 0u;
	state.memoryWriteBlockedAddress = m_memoryWriteBlockedAddress;
	state.pendingMemory = m_pendingMemory;
	state.statusWord = m_cop0Words[COP0_STATUS];
	state.systemVectorWord = m_cop0Words[COP0_SYSTEM_VECTOR];
	state.irqVectorWord = m_cop0Words[COP0_IRQ_VECTOR];
	state.previousRootContextWord = m_cop0Words[COP0_CONTEXT];
	state.causeWord = m_cop0Words[COP0_CAUSE];
	state.epcWord = m_cop0Words[COP0_EPC];
	state.badAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
	state.svcOperandsWord = m_cop0Words[COP0_SVC_OPERANDS];
	state.windowRequestWord = m_cop0Words[COP0_WINDOW_REQUEST];
	state.stringIndexTableWord = m_cop0Words[COP0_STRING_INDEX_TABLE];
	state.exceptionDomainWord = m_cop0Words[COP0_EDOMAIN];
	state.exceptionBasis = m_cop0Words[COP0_EBASIS];
	state.exceptionBacking = m_cop0Words[COP0_EBACKING];
	state.exceptionCapacity = m_cop0Words[COP0_ECAPACITY];
	state.vectorBacking = m_cop0Words[COP0_XBACKING];
	state.vectorCapacity = m_cop0Words[COP0_XCAPACITY];
	state.nmiReturnCauseWord = m_nmiReturnCauseWord;
	state.nmiReturnEpcWord = m_nmiReturnEpcWord;
	state.nmiReturnBadAddressWord = m_nmiReturnBadAddressWord;
	state.nmiReturnExceptionDomainWord = m_nmiReturnExceptionDomainWord;
	state.nonMaskableInterruptPending = (m_runSignals & RunNonMaskableInterrupt) != 0u;
	state.yieldRequested = (m_runSignals & RunYield) != 0u;
	return state;
}

void CPU::restoreRuntimeState(const CpuRuntimeState& state) {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	m_memory.clearMappedPageWriteWatches();
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if ((state.executionResidencyMask & (1u << index)) != 0u) {
			const auto boot = m_executionAddressSpace.resolveDomain(static_cast<ExecutionDomainId>(index) - 1);
			m_executionImagesByDomain[index] = activateExecutionImage(*boot, ExecutionImageUpdate::Restore);
		} else {
			m_executionImagesByDomain[index].reset();
		}
	}
	m_systemImage = m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)].get();
	Blua32ExecutionImage* executionImage = m_executionImagesByDomain[static_cast<size_t>(state.executionCartridgeSlot + 1)].get();
	latchActiveExecutionImage(state.executionCartridgeSlot, executionImage);

	selectBacking(state.registerBacking, state.registerCapacity, state.registerBase);
	m_nmiActive = state.nmiActive;
	m_lastExecutionDomainId = state.lastExecutionDomainId;
	m_pc = state.pc;
	lastPc = state.lastPc;
	m_haltedUntilIrq = state.haltedUntilIrq;
	m_exceptionActive = state.exceptionActive;
	m_interruptEventPending = state.interruptEventPending;
	m_memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
	m_pendingMemory = state.pendingMemory;
	m_cop0Words[COP0_STATUS] = state.statusWord;
	m_cop0Words[COP0_SYSTEM_VECTOR] = state.systemVectorWord;
	m_cop0Words[COP0_IRQ_VECTOR] = state.irqVectorWord;
	m_cop0Words[COP0_CONTEXT] = state.previousRootContextWord;
	m_cop0Words[COP0_CAUSE] = state.causeWord;
	m_cop0Words[COP0_EPC] = state.epcWord;
	m_cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
	m_cop0Words[COP0_SVC_OPERANDS] = state.svcOperandsWord;
	m_cop0Words[COP0_WINDOW_REQUEST] = state.windowRequestWord;
	m_cop0Words[COP0_STRING_INDEX_TABLE] = state.stringIndexTableWord;
	m_cop0Words[COP0_EDOMAIN] = state.exceptionDomainWord;
	m_cop0Words[COP0_EBASIS] = state.exceptionBasis;
	m_cop0Words[COP0_EBACKING] = state.exceptionBacking;
	m_cop0Words[COP0_ECAPACITY] = state.exceptionCapacity;
	m_cop0Words[COP0_XBACKING] = state.vectorBacking;
	m_cop0Words[COP0_XCAPACITY] = state.vectorCapacity;
	m_nmiReturnCauseWord = state.nmiReturnCauseWord;
	m_nmiReturnEpcWord = state.nmiReturnEpcWord;
	m_nmiReturnBadAddressWord = state.nmiReturnBadAddressWord;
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
	m_haltedUntilIrq = true;
	m_runSignals &= ~RunYield;
}

void CPU::hardHalt() {
	m_runSignals = (m_runSignals & ~RunYield) | RunHardHalted;
	m_haltedUntilIrq = false;
}


void CPU::clearHaltUntilIrq() {
	m_haltedUntilIrq = false;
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
	if (m_exceptionActive) return AcceptedInterruptKind::None;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		return AcceptedInterruptKind::NonMaskable;
	}
	if (canAcceptMaskableInterruptLine()) {
		return AcceptedInterruptKind::Maskable;
	}
	return AcceptedInterruptKind::None;
}

bool CPU::enterPendingInterrupt() {
	if (m_exceptionActive) return false;
	if (m_pendingMemory.kind != PendingMemoryKind::None) return false;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		m_runSignals &= ~RunNonMaskableInterrupt;
		const bool hadHaltLatch = m_haltedUntilIrq;
		const u32 returnCauseWord = m_cop0Words[COP0_CAUSE];
		const u32 returnEpcWord = m_cop0Words[COP0_EPC];
		const u32 returnBadAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
		const u32 returnExceptionDomainWord = m_cop0Words[COP0_EDOMAIN];
		m_haltedUntilIrq = false;
		enterException(
			*m_systemImage,
			m_cop0Words[COP0_SYSTEM_VECTOR],
			CPU_CAUSE_NMI,
			m_pc
		);
		m_nmiReturnCauseWord = returnCauseWord;
		m_nmiReturnEpcWord = returnEpcWord;
		m_nmiReturnBadAddressWord = returnBadAddressWord;
		m_nmiReturnExceptionDomainWord = returnExceptionDomainWord;
		if (!hadHaltLatch) m_interruptEventPending = true;
		return true;
	}
	const u32 enabledFlags = (m_cop0Words[COP0_STATUS] & CPU_STATUS_INTERRUPT_ENABLE_CURRENT) != 0u
		? m_irqController.enabledPendingFlags() : 0u;
	if (enabledFlags != 0u) {
		const bool user = isUserMode();
		const u32 irqVector = user ? m_cop0Words[COP0_IRQ_VECTOR] : 0u;
		const auto domain = user && irqVector == 0u ? m_activeExecutionDomainId : SYSTEM_EXECUTION_DOMAIN_ID;
		auto& image = *executionImageForDomain(domain);
		const u32 vector = irqVector != 0u ? irqVector : image.irqFunctionAddress;
		const u32 epc = m_pc;
		if (!m_haltedUntilIrq) m_interruptEventPending = true;
		m_haltedUntilIrq = false;
		enterException(image, vector, CPU_CAUSE_IRQ, epc);
		return true;
	}
	return false;
}

void CPU::enterSynchronousException(u32 causeWord) {
	m_pc = m_currentInstructionPc;
	return enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], causeWord, m_currentInstructionPc);
}

void CPU::enterSynchronousAddressException(u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(causeWord);
}

void CPU::enterInstructionFetchException(u32 causeWord, u32 pc) {
	instructionBudgetRemaining -= 1;
	m_pc = pc;
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], causeWord, pc);
}

void CPU::returnFromException() {
	if (isUserMode()) {
		enterSynchronousException(CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (!m_exceptionActive) {
		hardHalt();
		return;
	}
	if (!selectBacking(m_cop0Words[COP0_EBACKING], m_cop0Words[COP0_ECAPACITY], m_cop0Words[COP0_EBASIS])) return;
	const u32 bank = m_cop0Words[COP0_EDOMAIN];
	const auto domain = bank >> 31u ? SYSTEM_EXECUTION_DOMAIN_ID : static_cast<ExecutionDomainId>(bank & 1u);
	latchActiveExecutionImage(domain, executionImageForDomain(domain));
	m_pc = m_cop0Words[COP0_EPC];
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_RFE_RESTORE_MASK)
		| ((m_cop0Words[COP0_STATUS] >> 2u) & CPU_STATUS_RFE_RESTORE_MASK);
	m_exceptionActive = false;
	if (m_nmiActive) {
		m_nmiActive = false;
		m_cop0Words[COP0_CAUSE] = m_nmiReturnCauseWord;
		m_cop0Words[COP0_EPC] = m_nmiReturnEpcWord;
		m_cop0Words[COP0_BAD_ADDRESS] = m_nmiReturnBadAddressWord;
		m_cop0Words[COP0_EDOMAIN] = m_nmiReturnExceptionDomainWord;
	}
}

void CPU::executeSupervisorCall(int source, int width) {
	const u32 extent = source + std::max(1, width);
	if (extent > m_registers.size()) { faultRegisterExtent(extent); return; }
	m_cop0Words[COP0_SVC_OPERANDS] = static_cast<u32>(source) | (static_cast<u32>(width) << 16);
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_SYSCALL, m_pc);
}

void CPU::faultRegisterExtent(u32 count) {
	m_pc = m_currentInstructionPc;
	m_cop0Words[COP0_BAD_ADDRESS] = m_registerBase + count;
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_REGISTER_WINDOW, m_currentInstructionPc);
}

void CPU::enterException(
	Blua32ExecutionImage& vectorImage,
	u32 functionAddress,
	u32 causeWord,
	u32 epcWord
) {
	if (m_exceptionActive) {
		// A second synchronous fault cannot overwrite the interrupted PC or domain.
		hardHalt();
		return;
	}
	m_nmiActive = causeWord == CPU_CAUSE_NMI;
	m_cop0Words[COP0_EBASIS] = m_registerBase;
	m_cop0Words[COP0_EBACKING] = m_cop0Words[COP0_BACKING];
	m_cop0Words[COP0_ECAPACITY] = m_cop0Words[COP0_CAPACITY];
	m_exceptionActive = true;
	m_cop0Words[COP0_EDOMAIN] = static_cast<u32>(m_activeExecutionDomainId);
	m_cop0Words[COP0_EPC] = epcWord;
	m_cop0Words[COP0_CAUSE] = causeWord;
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
		| ((m_cop0Words[COP0_STATUS] << 2u) & CPU_STATUS_MODE_STACK_MASK);
	m_runSignals &= ~RunYield;
	if (!selectBacking(m_cop0Words[COP0_XBACKING], m_cop0Words[COP0_XCAPACITY], 0u)) return;
	if (!readFunctionRecordOnBus(vectorImage, functionAddress, executionBusSignalsForDomain(vectorImage.executionDomainId))) {
		hardHalt();
		return;
	}
	latchActiveExecutionImage(SYSTEM_EXECUTION_DOMAIN_ID, m_systemImage);
	m_pc = m_functionRecordLatch.codeAddress;
}

void CPU::blockMappedWrite(uint32_t address) {
	m_pc = m_currentInstructionPc;
	m_runSignals = (m_runSignals & ~RunYield) | RunMemoryBlocked;
	m_memoryWriteBlockedAddress = address;
}

void CPU::resumeMemoryWrite(uint32_t address) {
	// A device-ready edge releases only the instruction stalled on that raw MMIO target.
	if ((m_runSignals & RunMemoryBlocked) != 0u && m_memoryWriteBlockedAddress == address) {
		m_runSignals &= ~RunMemoryBlocked;
	}
}

#include "machine/cpu/cpu_memory.inl"
#include "machine/cpu/cpu_control.inl"

inline CPU::GrantAdmission CPU::admitGrant(int remainingCycles) const {
	if ((m_runSignals & (RunHardHalted | RunMemoryBlocked)) != 0u
		|| m_haltedUntilIrq)
		return GrantAdmission::Halted;
	if ((m_runSignals & RunYield) != 0u) return GrantAdmission::RequestedYield;
	if (remainingCycles <= 0) return GrantAdmission::OutOfCycles;
	return GrantAdmission::Admitted;
}

template <bool Instrumented>
RunResult CPU::runLoop(
	int instructionBudget
) {
	instructionBudgetRemaining = instructionBudget;
	ExecutionHookBinding hookBinding;
	if constexpr (Instrumented) {
		hookBinding = m_executionHookBinding;
	}
	Blua32ExecutionImage* image = nullptr;
	DecodedInstruction* decoded;
	DecodedInstructionPage* decodedPage = nullptr;
	u32 pageAddress = 0;
	u32 pc = 0;
	u32 nextPc = 0;
	bool localPc = false;
	// Preserve the local PC across ordinary dispatch. Like the dispatch
	// macros below, these transitions must not pass the locals by address.
#define PUBLISH_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		if (localPc) { \
			m_pc = nextPc; \
			localPc = false; \
		} \
	} \
} while (0)
#define RESUME_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		nextPc = m_pc; \
		localPc = true; \
	} \
} while (0)
	bool cacheableFetch = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	const NativeBlock* nativeBlock = nullptr;
	int nativeFirstDispatchCycles = 0;
	NativeCpuRunState nativeState(*this);
#define OBSERVE_SCALAR_ARITHMETIC(left, right) do { \
	if constexpr (!Instrumented) { \
		if (nativeState.replay && nativeState.replay->pc == pc && nativeState.replay->arithmetic) { \
			const auto assumption = *nativeState.replay->arithmetic; \
			nativeState.replay.reset(); \
			observeNativeArithmeticReplay(*decodedPage, (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES, \
				assumption, left, right); \
		} else if (isNativeWarmDispatch(decoded->dispatchOp)) { \
			decoded->observeNativeNumericTypes(left, right); \
		} \
	} \
} while (0)
#endif
	for (;;) {
		try {
			auto admission = admitGrant(instructionBudgetRemaining);
			if (admission == GrantAdmission::Admitted && m_pendingMemory.kind != PendingMemoryKind::None) {
				resumePendingMemoryOperation();
				admission = admitGrant(instructionBudgetRemaining);
			}
			switch (admission) {
				case GrantAdmission::Admitted: break;
				case GrantAdmission::Halted: return RunResult::Halted;
				case GrantAdmission::RequestedYield:
					m_runSignals &= ~RunYield;
					return RunResult::Yielded;
				case GrantAdmission::OutOfCycles: return RunResult::Yielded;
			}

			if constexpr (Instrumented) {
				if (!m_exceptionActive && (m_runSignals & RunNonMaskableInterrupt) != 0u) {
					enterPendingInterrupt();
					continue;
				}
				if (!m_exceptionActive && canAcceptMaskableInterruptLine()) {
					if ((hookBinding.preMaskableInterruptDomainMask
						& executionDomainBit(m_activeExecutionDomainId)) != 0u
						&& hookBinding.hook(
							hookBinding.context,
							m_activeExecutionDomainId,
							m_pc
						)) {
						return RunResult::ExecutionStopped;
					}
					enterPendingInterrupt();
					continue;
				}
			} else {
				if (!m_exceptionActive && ((m_runSignals & RunNonMaskableInterrupt) != 0u || canAcceptMaskableInterruptLine())) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					// The next instruction belongs to the interrupt handler; retry admission
					// for the suspended instruction after RFE instead.
					nativeState.replay.reset();
					nativeState.hotSidePc.reset();
#endif
					enterPendingInterrupt();
					continue;
				}
			}
			goto dispatch_fetch;

dispatch_fetch:
			pc = m_pc;
			image = instructionImage(pc);
			if constexpr (Instrumented) {
				const auto domain = image ? image->executionDomainId : m_activeExecutionDomainId;
				if ((hookBinding.domainMask & executionDomainBit(domain)) != 0u
					&& hookBinding.hook(hookBinding.context, domain, pc)) {
					return RunResult::ExecutionStopped;
				}
			}
			if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
				continue;
			}
			if (!image) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				continue;
			}
			pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
			decodedPage = &pageForPc(*image, pc);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
dispatch_bound_page:
			if constexpr (!Instrumented) {
				if (nativeState.hotSidePc) {
					const bool atTarget = *nativeState.hotSidePc == pc;
					nativeState.hotSidePc.reset();
					const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
					if (atTarget && !decodedPage->refreshState[word]
						&& isNativeWarmDispatch(decodedPage->words[word].dispatchOp))
						prepareNativeBlock(*image, *decodedPage, pc, m_executionBusSignals);
				}
			}
#endif
			u32 pageOffset;
			u8 refresh;
			pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
			refresh = decodedPage->refreshState[pageOffset];
			// A failing decode has not issued an instruction in this domain.
			// On a resident page, publish the domain once, not per scalar op.
			if (!(refresh & DECODED_REFRESH_DECODE)) m_lastExecutionDomainId = image->executionDomainId;
			goto dispatch_admit_word;

[[maybe_unused]] dispatch_decode:
			pageOffset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
			refresh = decodedPage->refreshState[pageOffset];
dispatch_admit_word:
			decoded = &decodedPage->words[pageOffset];
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			[[maybe_unused]] bool rewritten = false;
#endif
			if constexpr (!Instrumented) cacheableFetch = true;
			if ((Instrumented ? (refresh & DECODED_REFRESH_DECODE) : refresh) != 0u) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				rewritten = (refresh & DECODED_REFRESH_DECODE) && decoded->width != 0u;
#endif
				PUBLISH_SCALAR_FRONTIER();
				if (!decodeInstruction(*image, *decodedPage, pageOffset, pc, !Instrumented)) continue;
				m_lastExecutionDomainId = image->executionDomainId;
				if constexpr (!Instrumented) cacheableFetch = !(decodedPage->refreshState[pageOffset] & DECODED_REFRESH_DECODE);
			}
			m_currentInstructionPc = pc;
			nextPc = pc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
			if constexpr (Instrumented) m_pc = nextPc;
			else localPc = true;
			lastPc = nextPc - INSTRUCTION_BYTES;
			uint8_t dispatchOp;
			if constexpr (Instrumented) {
				dispatchOp = decoded->dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)
					? decoded->dispatchOp : decoded->op;
			} else {
				dispatchOp = decoded->dispatchOp;
			}
			instructionBudgetRemaining -= decoded->baseCycles;

#define IMAGE (*image)
#define REG(index) m_registers.get(static_cast<size_t>(index))
#define CYCLES_ADD(n) do { instructionBudgetRemaining -= (n); } while (0)
#define SET_REGISTER_FAST(index, valueExpr) m_registers.set(static_cast<size_t>(index), (valueExpr))
#define SET_NEXT_PC(target) do { \
	if constexpr (Instrumented) m_pc = target; \
	else nextPc = (target); \
} while (0)
// A decoded skip changes the local PC, just like a taken JMP. Only an
// actual fetch of the skipped encoding needs a published frame for faults.
#define DISPATCH_SKIP_NEXT() do { \
	if constexpr (!Instrumented) { \
		if (cacheableFetch && (nextPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress) { \
			const u32 skipped = (nextPc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES; \
			if (const u32 width = backedSkipWidth(*decodedPage, skipped)) { \
				nextPc += width * INSTRUCTION_BYTES; \
				DISPATCH_NEXT(); \
			} \
		} \
	} \
	PUBLISH_SCALAR_FRONTIER(); \
	skipNextInstruction(); \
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
				&& nativeComparisonPairsJump(decodedPage->words[word])) m_compilationEntry = false; \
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
		if (cacheableFetch && instructionBudgetRemaining > 0) { \
			pc = nextPc; \
			if ((pc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress) goto dispatch_decode; \
			PUBLISH_SCALAR_FRONTIER(); \
			goto dispatch_fetch; \
		} \
		PUBLISH_SCALAR_FRONTIER(); \
	} \
	goto dispatch_continue; \
} while (0)
#define DISPATCH_BLOCKED() do { return RunResult::Halted; } while (0)

dispatch_instruction:
			if (decoded->requiredSlots > m_registers.size()) {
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
				PUBLISH_SCALAR_FRONTIER();
				faultRegisterExtent(decoded->requiredSlots);
				DISPATCH_CONTINUE();
			}
			if constexpr (Instrumented) {
				switch (dispatchOp) {
				case static_cast<u8>(DecodedDispatchOp::ReservedInstruction):
					PUBLISH_SCALAR_FRONTIER();
					enterSynchronousException(CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					DISPATCH_CONTINUE();
				case static_cast<u8>(DecodedDispatchOp::Observe):
					goto dispatch_observe;
#define DISPATCH_INTERNAL(name) case static_cast<u8>(DecodedDispatchOp::name):
#include "machine/cpu/cpu_dispatch.inl"
#undef DISPATCH_INTERNAL
				}
			} else {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				// Warmth selects an execution tier for the admitted instruction.
				// It is not a guest opcode: dispatch the selected operation once.
				if (isNativeWarmDispatch(dispatchOp)) {
					const bool entry = m_compilationEntry;
					m_compilationEntry = rewritten || dispatchOp == static_cast<u8>(DecodedDispatchOp::NativeWarmBoundary);
					dispatchOp = decoded->op;
					// Mapped source discovery needs per-word heat, including ROM
					// entered at a previously sequential PC.
					if (entry || image->romFunctions.mappedCode || decodedPage->mapping.writeWatch.groups) {
						auto& visits = decodedPage->nativeVisits[pageOffset];
						if (visits < NATIVE_BLOCK_COMPILATION_THRESHOLD) ++visits;
						if (entry && visits == NATIVE_BLOCK_COMPILATION_THRESHOLD
							&& !(nativeState.replay && nativeState.replay->pc == pc && nativeState.replay->arithmetic)) {
							prepareNativeBlock(IMAGE, *decodedPage, pc, m_executionBusSignals);
							if (decoded->dispatchOp == static_cast<u8>(DecodedDispatchOp::NativeBlock))
								dispatchOp = decoded->dispatchOp;
						}
					}
				}
#endif
				// All selectors here are issued by decode or native publication.
				// Keep one handler per selector; only the branch mechanism differs.
#if defined(__GNUC__) && !defined(_MSC_VER)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wpedantic"
				static void* const targets[] = {
#define OP(name) &&op_##name,
#include "spec/blua32/opcode_list.inl"
// Warm selectors resolve above and are never indexed here.
#define TIER(name) nullptr,
#include "machine/cpu/decoded_dispatch_list.inl"
#undef TIER
#undef OP
				};
				static_assert(std::size(targets) == DECODED_DISPATCH_OP_COUNT);
				goto *targets[dispatchOp];
#pragma GCC diagnostic pop
#undef DISPATCH_LABEL
#define DISPATCH_LABEL(name) op_##name:
#define DISPATCH_INTERNAL(name) op_##name:
				{
#else
#define DISPATCH_INTERNAL(name) case static_cast<u8>(DecodedDispatchOp::name):
				switch (dispatchOp) {
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				DISPATCH_INTERNAL(NativeBlock) {
					// The CPU thread owns code publication and source writes. With no
					// intervening guest instruction, this is the same published entry;
					// interrupt entry above cancels the retry before any handler runs.
					// An interior scalar continuation may already have run before
					// reaching the next native entry. Only bypass its exact PC.
					const bool replay = nativeState.replay && nativeState.replay->pc == pc;
					if (!replay || !nativeState.replay->arithmetic) nativeState.replay.reset();
					if (replay || std::endian::native == std::endian::big) {
						m_compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b, decoded->c);
						dispatchOp = decoded->op;
						goto dispatch_instruction;
					}
					nativeBlock = decodedPage->nativeBlocks->entries[pageOffset].get();
					// The first instruction was admitted and charged with positive
					// budget; the native grant takes over that accounting.
					nativeFirstDispatchCycles = decoded->baseCycles;
					goto dispatch_native_block;
				}
#endif
				DISPATCH_INTERNAL(ReservedInstruction)
					PUBLISH_SCALAR_FRONTIER();
					enterSynchronousException(CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					DISPATCH_CONTINUE();
				DISPATCH_INTERNAL(Observe)
					goto dispatch_observe;
				DISPATCH_INTERNAL(FusedShlBxor)
				DISPATCH_INTERNAL(FusedShrBxor) {
					const int a = decoded->a;
					const int rkB = decoded->b;
					const int rkC = decoded->c;
					const Value& shiftLeftValue = readRK(IMAGE, m_registers, rkB);
					const Value& shiftRightValue = readRK(IMAGE, m_registers, rkC);
					const i32 shifted = dispatchOp == static_cast<u8>(DecodedDispatchOp::FusedShlBxor)
						? luaShiftLeft(integerOperand(shiftLeftValue), integerOperand(shiftRightValue))
						: luaShiftRight(integerOperand(shiftLeftValue), integerOperand(shiftRightValue));
					SET_REGISTER_FAST(
						a,
						valueInteger(shifted)
					);
					if (instructionBudgetRemaining <= 0) {
						PUBLISH_SCALAR_FRONTIER();
						DISPATCH_CONTINUE();
					}
					const u32 successorPc = nextPc;
					DecodedInstructionPage& successorPage = (successorPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress
						? *decodedPage : pageForPc(IMAGE, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						cacheableFetch = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(IMAGE,
							successorPage,
							successorOffset,
							successorPc,
							false
						)) {
							DISPATCH_CONTINUE();
						}
					}
					decoded = &successorPage.words[successorOffset];
					m_currentInstructionPc = successorPc;
					nextPc = successorPc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
					localPc = true;
					lastPc = successorPc
						+ ((static_cast<u32>(decoded->width) - 1u) * INSTRUCTION_BYTES);
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > m_registers.size()) {
						PUBLISH_SCALAR_FRONTIER();
						faultRegisterExtent(decoded->requiredSlots);
						DISPATCH_CONTINUE();
					}
					const Value& xorLeftValue = readRK(IMAGE, m_registers, decoded->b);
					const Value& xorRightValue = readRK(IMAGE, m_registers, decoded->c);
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
					const Value& addLeftValue = readRK(IMAGE, m_registers, rkB);
					const Value& addRightValue = readRK(IMAGE, m_registers, rkC);
					SET_REGISTER_FAST(
						a,
						valueAdd(addLeftValue, addRightValue)
					);
					if (instructionBudgetRemaining <= 0) {
						PUBLISH_SCALAR_FRONTIER();
						DISPATCH_CONTINUE();
					}
					const u32 successorPc = nextPc;
					DecodedInstructionPage& successorPage = (successorPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress
						? *decodedPage : pageForPc(IMAGE, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						cacheableFetch = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(IMAGE,
							successorPage,
							successorOffset,
							successorPc,
							false
						)) {
							DISPATCH_CONTINUE();
						}
					}
					decoded = &successorPage.words[successorOffset];
					m_currentInstructionPc = successorPc;
					nextPc = successorPc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
					localPc = true;
					lastPc = successorPc
						+ ((static_cast<u32>(decoded->width) - 1u) * INSTRUCTION_BYTES);
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > m_registers.size()) {
						PUBLISH_SCALAR_FRONTIER();
						faultRegisterExtent(decoded->requiredSlots);
						DISPATCH_CONTINUE();
					}
					const Value& shiftLeftValue = readRK(IMAGE, m_registers, decoded->b);
					const Value& shiftRightValue = readRK(IMAGE, m_registers, decoded->c);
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
				PUBLISH_SCALAR_FRONTIER();
				const int nativeBudget = instructionBudgetRemaining + nativeFirstDispatchCycles;
				nativeState.enter(*image, nativeBudget);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				const int nativeStartBudget = nativeState.state.remainingCycles;
#endif
				nativeBlock->execute(nativeState);
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
				// Helpers publish the authoritative CPU grant before returning or
				// reporting an error; the native state's copy can then be stale.
				m_diagnosticExecutionProfile.nativeOriginCycles += static_cast<i64>(nativeStartBudget) - instructionBudgetRemaining;
				const auto& counts = nativeState.state.diagnosticOpcodes;
				auto& total = m_diagnosticExecutionProfile.nativeOpcodes;
				total.call += counts.call;
				total.setfield += counts.setfield;
				total.concat += counts.concat;
				total.concatn += counts.concatn;
#endif
				if (nativeState.error) std::rethrow_exception(std::exchange(nativeState.error, {}));
				DISPATCH_CONTINUE();
			}
#endif


dispatch_observe:
			PUBLISH_SCALAR_FRONTIER();
			cacheableFetch = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			m_compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b, decoded->c);
#endif
			// Observation precedes the original instruction's charge.
			instructionBudgetRemaining += decoded->baseCycles;
			m_instructionObserver.observe(m_instructionObserver.context, image->executionDomainId, pc, m_registers);
			RESUME_SCALAR_FRONTIER();
			dispatchOp = decoded->op;
			instructionBudgetRemaining -= decoded->baseCycles;
			goto dispatch_instruction;

dispatch_continue:
#undef DISPATCH_BLOCKED
#undef DISPATCH_NEXT
#undef DISPATCH_CONTINUE
#undef DISPATCH_LABEL
#undef DISPATCH_SKIP_NEXT
#undef COMPARISON_FALLTHROUGH
#undef SET_NEXT_PC
#undef SET_REGISTER_FAST
#undef CYCLES_ADD
#undef REG
#undef IMAGE
			continue;
		} catch (const OperandTrap&) {
			PUBLISH_SCALAR_FRONTIER();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			nativeState.replay.reset();
#endif
			enterSynchronousException(CPU_CAUSE_CODE_TRAP);
		} catch (...) {
			PUBLISH_SCALAR_FRONTIER();
			throw;
		}
	}
}

#undef RESUME_SCALAR_FRONTIER
#undef PUBLISH_SCALAR_FRONTIER
#undef OBSERVE_SCALAR_ARITHMETIC

int CPU::remainingDeviceCycles() const {
	// Bare CPU execution supplies only an explicit clock horizon.
	return m_deviceClock == nullptr ? std::max(0, instructionBudgetRemaining) : m_deviceClock->cyclesUntilDeadline();
}

RunResult CPU::run(int instructionBudget, CpuRunKind kind, const DeviceScheduler* deviceClock) {
	m_deviceClock = deviceClock;
	ScopeExit endClock([this] { m_deviceClock = nullptr; });
	m_runKind = kind;
	ScopeExit endGrant([this] { m_runKind = CpuRunKind::Idle; });
	if (m_unpublishedRomMask != 0u)
		throw BMSX_RUNTIME_ERROR("Installed ROM must be published before CPU execution.");
	return m_runEntry(*this, instructionBudget);
}

RunResult CPU::runNormal(CPU& cpu, int instructionBudget) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	cpu.synchronizeNativeHistoryWrites();
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	cpu.publishNativeCompilation();
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (auto* image = cpu.m_activeExecutionImage; image && image->nativeWarmup.entryPc
		&& cpu.admitGrant(instructionBudget) == GrantAdmission::Admitted
		&& cpu.m_pendingMemory.kind == PendingMemoryKind::None
		&& cpu.peekPendingInterrupt() == AcceptedInterruptKind::None) {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		// Preserve the request until no worker snapshot can overlap it.
		if (!cpu.m_nativeCompilerWorker || cpu.m_nativeCompilerWorker->idle())
#endif
		{
			auto& warmup = image->nativeWarmup;
			cpu.prepareNativeImageCode(*image, warmup.entryPc);
			warmup.entryPc.reset();
			warmup.consumed = true;
		}
	}
#endif
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	cpu.serviceNativeDemand();
#endif
	return cpu.runLoop<false>(instructionBudget);
}

RunResult CPU::runInstrumented(CPU& cpu, int instructionBudget) {
	return cpu.runLoop<true>(instructionBudget);
}

void CPU::setInstructionObserver(InstructionObserverBinding binding) {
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
	m_runEntry = binding.hook == nullptr
		? &CPU::runNormal
		: &CPU::runInstrumented;
}

ExecutionDomainId CPU::readLastExecutionDomain() const {
	return m_lastExecutionDomainId;
}

u32 CPU::readCurrentInstructionPc() const {
	return m_currentInstructionPc;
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


u32 CPU::readExceptionDomainWord() const {
	return m_cop0Words[COP0_EDOMAIN];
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

} // namespace bmsx
