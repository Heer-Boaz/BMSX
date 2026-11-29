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
	, m_stringPool(memory)
	, m_rootView(memory)
	, m_irqView(memory)
	, m_transferViews{Thread{memory}, Thread{memory}} {
	m_memory.setRamBusEnd(DYNAMIC_RAM_BASE);
	m_cop0Words[COP0_STATUS] = CPU_STATUS_CART_ENTRY;

	m_activeThread = &m_rootView;
	m_memory.attachMappedPageInvalidator(*this);
}

static_assert(CPU_RESET_BANK_ADDRESS + THREAD_HEAP_BYTES == CPU_RESET_BANK_END);
static_assert(CPU_FIXED_FRAME_ADDRESS + CPU_FIXED_FRAME_COUNT * FRAME_CONTROL_BYTES <= CPU_FIXED_VALUE_ADDRESS);
static_assert(CPU_FIXED_VALUE_ADDRESS + CPU_FIXED_VALUE_COUNT * THREAD_STACK_SLOT_BYTES == CPU_FIXED_VALUE_END);

void CPU::initializeResetBank() {
	const u32 offset = CPU_RESET_BANK_ADDRESS - RAM_BASE, bytes = CPU_RESET_BANK_END - CPU_RESET_BANK_ADDRESS;
	const u32 frames = CPU_FIXED_FRAME_ADDRESS - RAM_BASE, frameBytes = CPU_FIXED_FRAME_COUNT * FRAME_CONTROL_BYTES;
	const u32 values = CPU_FIXED_VALUE_ADDRESS - RAM_BASE, valueBytes = CPU_FIXED_VALUE_END - CPU_FIXED_VALUE_ADDRESS;
	std::memset(m_memory.ramData() + offset, 0, bytes);
	std::memset(m_memory.ramData() + frames, 0, frameBytes);
	std::memset(m_memory.ramData() + values, 0, valueBytes);
	m_memory.invalidateRamWrite(offset, bytes);
	m_memory.invalidateRamWrite(frames, frameBytes);
	m_memory.invalidateRamWrite(values, valueBytes);
	m_memory.writeRamRecordPair(CPU_RESET_BANK_ADDRESS + static_cast<u32>(ThreadField::StackBlock),
		CPU_FIXED_VALUE_ADDRESS, CPU_FIXED_VALUE_COUNT);
	m_memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + static_cast<u32>(ThreadField::FrameCapacity), CPU_FIXED_FRAME_COUNT);
	m_memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + static_cast<u32>(ThreadField::FrameBlock), CPU_FIXED_FRAME_ADDRESS);
	m_rootView.select(CPU_RESET_BANK_ADDRESS);
	m_rootView.bindStack();
	m_rootView.reserveFixedFrameViews();
	m_memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, 0u, 0u);
	m_memory.writeRamRecordWord(CPU_IRQ_VECTOR_ADDRESS, 0u);
	m_irqView.select(0u);
	m_activeThread = &m_rootView;
}

void CPU::bindFixedIrqBank() {
	m_irqView.select(CPU_RESET_BANK_ADDRESS);
	m_irqView.bindStack();
	m_irqView.reserveFixedFrameViews();
}

CPU::~CPU() {
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	m_nativeCompilerWorker.reset();
#endif
	m_memory.detachMappedPageInvalidator();
}



void CPU::reset() {
	if (fixedInterruptDefersReset()) throw BMSX_RUNTIME_ERROR("System IRQ must retire before reset.");
	const u32 previousRoot = m_rootView.address;
	if (previousRoot != 0u && previousRoot != CPU_RESET_BANK_ADDRESS) {
		m_cop0Words[COP0_CONTEXT] = previousRoot;
		m_cop0Words[COP0_PREVIOUS_ACTIVE] = fixedInterruptActive()
			? m_memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS) : m_activeThread->address;
	}
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	const Blua32ExecutionBoot systemBoot =
		m_executionAddressSpace.resolveSystemDomain();
	const u32 systemResetFunctionAddress = systemBoot.startupFunctionAddress;
	const u32 systemExceptionFunctionAddress = systemBoot.exceptionFunctionAddress;
	for (auto& view : m_transferViews) view.select(0u);
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
	m_interruptEventPending = false;
	m_runSignals = 0u;
	m_memoryWriteBlockedAddress = 0u;
	m_pendingMemory.kind = PendingMemoryKind::None;
	m_programExecutionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	m_cop0Words[COP0_STATUS] = CPU_STATUS_SYSTEM_ENTRY;
	m_cop0Words[COP0_CAUSE] = 0u;
	m_cop0Words[COP0_EPC] = 0u;
	m_cop0Words[COP0_BAD_ADDRESS] = 0u;
	m_cop0Words[COP0_SVC_OPERANDS] = 0u;
	m_cop0Words[COP0_WINDOW_REQUEST] = 0u;
	m_cop0Words[COP0_STRING_INDEX_TABLE] = 0u;
	m_exceptionDomainWord = 0u;
	m_nmiReturnCauseWord = 0u;
	m_nmiReturnEpcWord = 0u;
	m_nmiReturnBadAddressWord = 0u;
	m_nmiReturnExceptionDomainWord = 0u;
	m_memory.clearMappedPageWriteWatches();
	initializeResetBank();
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
	enterDirectFrame(0u);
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

Blua32ExecutionImage* CPU::instructionImageForFrame(const CallFrame& frame, u32 pc) const {
	// A raw branch changes the instruction source, not the activation's
	// cartridge selection or authority.
	return pc - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE ? m_systemImage : frame.executionImage;
}

void CPU::latchActiveExecutionImage(ExecutionDomainId domain, Blua32ExecutionImage* image) {
	m_activeExecutionDomainId = domain;
	m_activeExecutionImage = image;
	m_executionBusSignals = executionBusSignalsForDomain(domain);
}

void CPU::resumeFrameBank() {
	if (auto* frame = m_activeThread->currentFrame) {
		const auto domain = frame->savedExecutionBank();
		if (domain == m_activeExecutionDomainId && frame->executionImage == m_activeExecutionImage) return;
		auto* image = executionImageForDomain(domain);
		if (image != frame->executionImage) {
			frame->executionImage = image;
			frame->decodedPage = nullptr;
			frame->compilationEntry = true;
		}
		latchActiveExecutionImage(domain, image);
	}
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
	auto previousImage = std::move(imageEntry);
	Blua32ExecutionImage* activatedImage = image.get();
	imageEntry = std::move(image);
	m_unpublishedRomMask &= ~executionDomainBit(activatedImage->executionDomainId);
	if (activatedImage->executionDomainId == SYSTEM_EXECUTION_DOMAIN_ID) {
		m_systemImage = activatedImage;
	}
	if (previousImage) {
		visitThreadViews([&](Thread& thread) {
			for (auto* frame = thread.firstFrame; frame; frame = frame->next) {
				// A frame may have fetched from the replaced ROM without
				// changing its own activation bank.
				frame->decodedPage = nullptr;
				frame->compilationEntry = true;
				if (frame->executionImage == previousImage.get()) frame->executionImage = activatedImage;
			}
		});
	}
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

void CPU::bindPhysicalFrames(Thread& thread) {
	thread.bindFrameViews();
	for (auto* frame = thread.currentFrame; frame; frame = frame->previous)
		frame->executionImage = m_executionImagesByDomain[static_cast<size_t>(frame->savedExecutionBank() + 1)].get();
}

Thread& CPU::bindThread(u32 address, bool authored) {
	Thread* retained = address == m_rootView.address ? &m_rootView
		: address == CPU_RESET_BANK_ADDRESS ? &m_irqView : nullptr;
	if (!retained) {
		for (auto& view : m_transferViews) {
			if (view.address != address) continue;
			retained = &view;
			break;
		}
	}
	if (retained) {
		// Software can edit the saved frame and Value backing while dormant.
		if (authored) bindPhysicalFrames(*retained);
		return *retained;
	}
	// Keep the currently selected view while binding the next one.
	auto& view = m_activeThread == &m_transferViews[0] ? m_transferViews[1] : m_transferViews[0];
	view.select(address);
	bindPhysicalFrames(view);
	return view;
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

DecodedInstructionPage& CPU::decodedPageForFrame(CallFrame& frame, Blua32ExecutionImage& image, u32 pc) {
	const u32 pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
	// Banked keys always carry a nonzero high lane. An address-only hit
	// therefore needs no cartridge selection, even across a socket switch.
	if (frame.decodedPage && frame.decodedPage->mapping.key == pageAddress) return *frame.decodedPage;
	const auto slot = m_memory.cartridgeController().selectedSlot(m_executionBusSignals);
	const u64 key = mappedPageAddressKey(pageAddress, slot);
	if (frame.decodedPage && frame.decodedPage->mapping.key == key) {
		return *frame.decodedPage;
	}
	auto& directory = image.decodedPages;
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


// A zero width requires an architectural fetch (including any WIDE body fault).
static inline u32 backedSkipWidth(const DecodedInstructionPage& page, u32 offset) {
	if (!(page.refreshState[offset] & DECODED_REFRESH_DECODE)) return page.words[offset].width;
	if (!page.mapping.readBytes) return 0;
	const u32 head = readLE32(page.mapping.readBytes + offset * INSTRUCTION_BYTES);
	if (instructionOpcode(head) != static_cast<u8>(OpCode::WIDE)) return 1;
	return offset + 1u < DECODED_PAGE_WORDS ? 2u : 0u;
}

void CPU::skipNextInstruction(CallFrame& frame) {
	const u32 pc = frame.readControl(FrameField::Pc);
	auto& image = *instructionImageForFrame(frame, pc);
	DecodedInstructionPage& page = decodedPageForFrame(frame, image, pc);
	const u32 offset = (pc & MAPPED_PAGE_BYTE_MASK) >> 2;
	u32 width = backedSkipWidth(page, offset);
	if (!width) {
		// Preserve mapped fetch effects and cross-page WIDE body faults.
		if (!decodeInstruction(frame, image, page, offset, pc, false)) return;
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

void CPU::selectRamEnd(CallFrame& frame, u32 address) {
	if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
		|| m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	const u32 end = address & ~(HEAP_PAGE_SIZE - 1u);
	if (end < DYNAMIC_RAM_BASE || end > RAM_BASE + m_memory.ramByteCount() - RUNTIME_MANAGEMENT_SIZE) {
		enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return;
	}
	m_memory.setRamBusEnd(end);
	requestYield();
}

void CPU::activateRootContext(u32 address) {
	using F = ThreadField;
	if (fixedInterruptActive() || !resetBankSelected() || isUserMode() || m_activeThread->frameDepth() != 1u
		|| (address & 3u) != 0u || address < m_memory.ramBusEnd() || !m_memory.isRamRange(address, THREAD_HEAP_BYTES, true)) {
		hardHalt();
		return;
	}
	const u32 stack = m_memory.readRamRecordWord(address + static_cast<u32>(F::StackBlock));
	const u32 values = m_memory.readRamRecordWord(address + static_cast<u32>(F::StackCapacity));
	const u32 frames = m_memory.readRamRecordWord(address + static_cast<u32>(F::FrameBlock));
	const u32 frameCount = m_memory.readRamRecordWord(address + static_cast<u32>(F::FrameCapacity));
	if (m_memory.readRamRecordWord(address + static_cast<u32>(F::FrameDepth)) != 1u || frameCount < 2u || frameCount > MAIN_RAM_SIZE / FRAME_CONTROL_BYTES || values > MAX_THREAD_VALUE_SLOTS
		|| ((stack | frames) & 3u) != 0u || stack < m_memory.ramBusEnd() || frames < m_memory.ramBusEnd()
		|| !m_memory.isRamRange(stack, static_cast<size_t>(values) * THREAD_STACK_SLOT_BYTES, true)
		|| !m_memory.isRamRange(frames, static_cast<size_t>(frameCount) * FRAME_CONTROL_BYTES, true)) {
		hardHalt();
		return;
	}
	const u32 pc = m_memory.readRamRecordWord(frames + static_cast<u32>(FrameField::Pc));
	const u32 fn = m_memory.readRamRecordWord(frames + static_cast<u32>(FrameField::Function));
	const u32 flags = m_memory.readRamRecordWord(frames + static_cast<u32>(FrameField::Flags));
	if (frameExecutionBank(flags) != SYSTEM_EXECUTION_DOMAIN_ID || pc >= SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE
		|| !m_systemImage->admitsFunctionPc(fn, pc)) {
		hardHalt();
		return;
	}
	// Operand projections describe the newly selected immutable image. The
	// namespace records and installed backing already belong to machine RAM.
	auto& image = *m_systemImage;
	const u32 binding = executionImageBindingOffset(SYSTEM_EXECUTION_DOMAIN_ID);
	const u32 strings = m_memory.readRamRecordWord(binding + EXECUTION_IMAGE_BINDING_STRINGS_OFFSET);
	bindConstantStrings(image, strings);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
	discardNativeCompilation();
#endif
	for (const auto& entry : image.decodedPages.entries()) {
		auto& page = entry->page;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		page.retireNativeBlocks(0u, DECODED_PAGE_WORDS);
#endif
		page.refreshState.fill(DECODED_REFRESH_DECODE);
		for (auto& decoded : page.words) decoded.width = 0u;
	}
	m_memory.writeRamRecordWord(CPU_RESET_BANK_ADDRESS + static_cast<u32>(F::FrameDepth), 0u);
	m_activeThread->setStackTop(0);
	bindFixedIrqBank();
	m_rootView.select(address);
	bindPhysicalFrames(m_rootView);
	m_cop0Words[COP0_CONTEXT] = 0u;
	m_cop0Words[COP0_PREVIOUS_ACTIVE] = 0u;
	requestYield();
}

void CPU::selectExecutionContext(CallFrame& frame, u32 address) {
	if (!supervisorSystemInstruction() || resetBankSelected()) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if ((address & 3u) != 0u || address < m_memory.ramBusEnd() || !m_memory.isRamRange(address, THREAD_HEAP_BYTES, true)) {
		enterSynchronousAddressException(frame, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, address);
		return;
	}
	m_activeThread = &bindThread(address, true);
	resumeFrameBank();
	m_runSignals |= RunThreadSwitch | RunYield;
}

void CPU::installSystemVector(CallFrame& frame, u32 address, int field) {
	// A cartridge exception frame executes in supervisor mode but cannot
	// reprogram the System exception vector.
	if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
		|| m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	const auto& directory = m_systemImage->romFunctions;
	const auto* version = directory.mappedCode ? nullptr : directory.find(address);
	if (!version || version->codeAddress >= version->endPc) {
		enterSynchronousAddressException(frame, (address & 3u) != 0u
			? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, address);
		return;
	}
	if (field == COP0_IRQ_VECTOR) m_memory.writeRamRecordWord(CPU_IRQ_VECTOR_ADDRESS, address);
	else m_cop0Words[COP0_SYSTEM_VECTOR] = address;
}

void CPU::transferExceptionVector(CallFrame& frame, u32 target) {
	if (m_activeExecutionDomainId != SYSTEM_EXECUTION_DOMAIN_ID
		|| m_currentInstructionPc - SYSTEM_ROM_BASE >= SYSTEM_ROM_SIZE) {
		enterSynchronousException(frame, CPU_CAUSE_CODE_COPROCESSOR_UNUSABLE);
		return;
	}
	if (!frame.hasControlFlag(FRAME_EXCEPTION)) {
		hardHalt();
		return;
	}
	const u32 address = target & CPU_EXCEPTION_TARGET_ADDRESS_MASK;
	const auto signals = mappedBusSignalsForCartridgeSlot(target >> CPU_EXCEPTION_TARGET_SOCKET_SHIFT);
	if (!readFunctionRecordOnBus(*m_systemImage, address, signals)) {
		hardHalt();
		return;
	}
	// Only the outer fixed exception can transfer into the retained frame bank.
	const bool resumesContext = fixedInterruptActive() && !frame.previous;
	if (resetBankSelected() && m_functionRecordLatch.image->executionDomainId >= 0 && !resumesContext) {
		hardHalt();
		return;
	}
	const bool nmi = frame.hasControlFlag(FRAME_NMI);
	m_activeThread->leaveFrame();
	if (resumesContext) resumeInterruptedContext();
	enterDirectFrame(FRAME_EXCEPTION | (nmi ? FRAME_NMI : 0u), m_cop0Words[COP0_EPC]);
}

void CPU::resumeInterruptedContext() {
	const u32 context = m_memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS);
	m_memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, 0u, 0u);
	auto& thread = bindThread(context);
	if (thread.currentFrameViewMatches()) thread.bindStack(true);
	else bindPhysicalFrames(thread);
	m_activeThread = &thread;
	m_runSignals |= RunThreadSwitch | RunYield;
}

void CPU::executeFunctionAddress(u32 functionAddress) {
	// A normal transfer reuses the receiving bank; it cannot retain reset authority.
	const bool fixed = fixedInterruptActive();
	if (!fixed && resetBankSelected()) { hardHalt(); return; }
	if (!readFunctionRecordOnBus(*m_activeExecutionImage, functionAddress, MAPPED_BUS_MASTER_CPU)) {
		hardHalt();
		return;
	}
	if (fixed) {
		m_irqView.discardFrames();
		resumeInterruptedContext();
	}
	m_activeThread->discardFrames();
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
	[[maybe_unused]] const auto* entry = enterDirectFrame(0u);
	if (!entry) return;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	// A later native grant may warm this entry. EXEC only commits the machine
	// activation and never waits for or runs the compiler itself.
	auto& warmup = m_activeExecutionImage->nativeWarmup;
	if (m_activeExecutionDomainId >= 0 && !warmup.consumed) warmup.entryPc = entry->readControl(FrameField::Pc);
#endif
}

CpuRuntimeState CPU::captureRuntimeState() const {
	CpuRuntimeState state;
	state.rootThreadAddress = m_rootView.address;
	state.activeThreadAddress = m_activeThread->address;
	state.haltedUntilIrqThreadAddress = m_haltedUntilIrqThreadAddress;
	state.executionCartridgeSlot = m_activeExecutionDomainId;
	state.programExecutionDomainId = m_programExecutionDomainId;
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if (m_executionImagesByDomain[index]) {
			state.executionResidencyMask |= 1u << index;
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
	state.statusWord = m_cop0Words[COP0_STATUS];
	state.systemVectorWord = m_cop0Words[COP0_SYSTEM_VECTOR];
	state.previousRootContextWord = m_cop0Words[COP0_CONTEXT];
	state.previousActiveContextWord = m_cop0Words[COP0_PREVIOUS_ACTIVE];
	state.causeWord = m_cop0Words[COP0_CAUSE];
	state.epcWord = m_cop0Words[COP0_EPC];
	state.badAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
	state.svcOperandsWord = m_cop0Words[COP0_SVC_OPERANDS];
	state.windowRequestWord = m_cop0Words[COP0_WINDOW_REQUEST];
	state.stringIndexTableWord = m_cop0Words[COP0_STRING_INDEX_TABLE];
	state.exceptionDomainWord = m_exceptionDomainWord;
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
	m_rootView.select(state.rootThreadAddress);
	const bool boardBank = state.rootThreadAddress == CPU_RESET_BANK_ADDRESS;
	for (auto& view : m_transferViews) view.select(0u);
	m_activeThread = &m_rootView;
	m_memory.clearMappedPageWriteWatches();
	for (size_t index = 0; index < m_executionImagesByDomain.size(); ++index) {
		if ((state.executionResidencyMask & (1u << index)) != 0u) {
			const auto boot = m_executionAddressSpace.resolveDomain(static_cast<ExecutionDomainId>(index) - 1);
			m_executionImagesByDomain[index] = activateExecutionImage(*boot, boardBank ? ExecutionImageUpdate::Select : ExecutionImageUpdate::Restore);
		} else {
			m_executionImagesByDomain[index].reset();
		}
	}
	m_systemImage = m_executionImagesByDomain[static_cast<size_t>(SYSTEM_EXECUTION_DOMAIN_ID + 1)].get();
	Blua32ExecutionImage* executionImage = m_executionImagesByDomain[static_cast<size_t>(state.executionCartridgeSlot + 1)].get();
	latchActiveExecutionImage(state.executionCartridgeSlot, executionImage);

	bindPhysicalFrames(m_rootView);
	m_activeThread = &bindThread(state.activeThreadAddress);
	if (!boardBank) {
		bindFixedIrqBank();
		if (fixedInterruptActive()) bindPhysicalFrames(m_irqView);
	} else m_irqView.select(0u);
	if (auto* current = m_activeThread->currentFrame) current->executionImage = m_activeExecutionImage;

	m_programExecutionDomainId = state.programExecutionDomainId;
	m_lastExecutionDomainId = state.lastExecutionDomainId;
	lastPc = state.lastPc;
	m_haltedUntilIrqFrameDepth = state.haltedUntilIrqFrameDepth;
	m_haltedUntilIrqThreadAddress = state.haltedUntilIrqThreadAddress;
	m_interruptEventPending = state.interruptEventPending;
	m_memoryWriteBlockedAddress = state.memoryWriteBlockedAddress;
	m_pendingMemory = state.pendingMemory;
	m_cop0Words[COP0_STATUS] = state.statusWord;
	m_cop0Words[COP0_SYSTEM_VECTOR] = state.systemVectorWord;
	m_cop0Words[COP0_CONTEXT] = state.previousRootContextWord;
	m_cop0Words[COP0_PREVIOUS_ACTIVE] = state.previousActiveContextWord;
	m_cop0Words[COP0_CAUSE] = state.causeWord;
	m_cop0Words[COP0_EPC] = state.epcWord;
	m_cop0Words[COP0_BAD_ADDRESS] = state.badAddressWord;
	m_cop0Words[COP0_SVC_OPERANDS] = state.svcOperandsWord;
	m_cop0Words[COP0_WINDOW_REQUEST] = state.windowRequestWord;
	m_cop0Words[COP0_STRING_INDEX_TABLE] = state.stringIndexTableWord;
	m_exceptionDomainWord = state.exceptionDomainWord;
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
	m_haltedUntilIrqFrameDepth = static_cast<int>(m_activeThread->frameDepth());
	m_haltedUntilIrqThreadAddress = m_activeThread->address;
	m_runSignals &= ~RunYield;
}

void CPU::hardHalt() {
	m_runSignals = (m_runSignals & ~RunYield) | RunHardHalted;
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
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

bool CPU::hasFramesAbove(u32 context, int depth) const {
	return (fixedInterruptActive() && m_memory.readRamRecordWord(CPU_INTERRUPTED_CONTEXT_ADDRESS) == context)
		|| static_cast<int>(ThreadRecord::count(m_memory, context, ThreadField::FrameDepth)) > depth;
}

AcceptedInterruptKind CPU::peekPendingInterrupt() const {
	if (fixedInterruptActive()) return AcceptedInterruptKind::None;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		return AcceptedInterruptKind::NonMaskable;
	}
	if (canAcceptMaskableInterruptLine()) {
		return AcceptedInterruptKind::Maskable;
	}
	return AcceptedInterruptKind::None;
}

bool CPU::enterPendingInterrupt() {
	if (fixedInterruptActive()) return false;
	if (m_pendingMemory.kind != PendingMemoryKind::None) return false;
	if ((m_runSignals & RunNonMaskableInterrupt) != 0u) {
		m_runSignals &= ~RunNonMaskableInterrupt;
		const bool hadHaltLatch = m_haltedUntilIrqFrameDepth >= 0;
		const u32 returnCauseWord = m_cop0Words[COP0_CAUSE];
		const u32 returnEpcWord = m_cop0Words[COP0_EPC];
		const u32 returnBadAddressWord = m_cop0Words[COP0_BAD_ADDRESS];
		const u32 returnExceptionDomainWord = m_exceptionDomainWord;
		clearHaltAfterAcceptedInterrupt();
		enterException(
			*m_systemImage,
			m_cop0Words[COP0_SYSTEM_VECTOR],
			CPU_CAUSE_NMI,
			m_activeThread->currentFrame->readControl(FrameField::Pc)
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
		const bool canDetach = !resetBankSelected();
		const u32 irqVector = user && canDetach ? m_memory.readRamRecordWord(CPU_IRQ_VECTOR_ADDRESS) : 0u;
		const auto domain = user && irqVector == 0u ? m_programExecutionDomainId : SYSTEM_EXECUTION_DOMAIN_ID;
		auto& image = *executionImageForDomain(domain);
		const u32 vector = irqVector != 0u ? irqVector : image.irqFunctionAddress;
		const u32 epc = m_activeThread->currentFrame->readControl(FrameField::Pc);
		const u32 accepted = enabledFlags | (isHaltedUntilIrq() ? CPU_INTERRUPT_STATE_HALT : 0u);
		if (m_haltedUntilIrqFrameDepth < 0) m_interruptEventPending = true;
		clearHaltAfterAcceptedInterrupt();
		latchExceptionEntry(CPU_CAUSE_IRQ, epc);
		if (!readFunctionRecordOnBus(image, vector, executionBusSignalsForDomain(domain))) {
			hardHalt();
			return true;
		}
		if (canDetach && (irqVector != 0u || !user)) {
			m_memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, m_activeThread->address, accepted);
			m_activeThread = &m_irqView;
		}
		enterDirectFrame(FRAME_EXCEPTION, epc);
		return true;
	}
	return false;
}

CallFrame* CPU::enterSynchronousException(CallFrame& interruptedFrame, u32 causeWord) {
	interruptedFrame.writeControl(FrameField::Pc, m_currentInstructionPc);
	return enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], causeWord, m_currentInstructionPc);
}

void CPU::enterSynchronousAddressException(CallFrame& interruptedFrame, u32 causeWord, u32 address) {
	m_cop0Words[COP0_BAD_ADDRESS] = address;
	enterSynchronousException(interruptedFrame, causeWord);
}

void CPU::enterInstructionFetchException(CallFrame& interruptedFrame, u32 causeWord, u32 pc) {
	instructionBudgetRemaining -= 1;
	interruptedFrame.writeControl(FrameField::Pc, pc);
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], causeWord, pc);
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
	const bool returnFromNmi = m_activeThread->currentFrame->hasControlFlag(FRAME_NMI);
	const u32 returnPc = m_cop0Words[COP0_EPC];
	m_activeThread->leaveFrame();
	if (fixedInterruptActive() && m_irqView.frameDepth() == 0u) resumeInterruptedContext();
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
		m_exceptionDomainWord = m_nmiReturnExceptionDomainWord;
	}
}

void CPU::executeSupervisorCall(CallFrame& frame, int source, int width) {
	const u32 extent = source + std::max(1, width);
	if (extent > frame.registers.size()) { faultRegisterExtent(frame, extent); return; }
	m_cop0Words[COP0_SVC_OPERANDS] = static_cast<u32>(source) | (static_cast<u32>(width) << 16);
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_SYSCALL, frame.readControl(FrameField::Pc));
}

void CPU::faultRegisterExtent(CallFrame& frame, u32 count) {
	frame.writeControl(FrameField::Pc, m_currentInstructionPc);
	m_cop0Words[COP0_BAD_ADDRESS] = frame.stackBase() + count;
	m_cop0Words[COP0_WINDOW_REQUEST] = 0x80000000u;
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_REGISTER_WINDOW, m_currentInstructionPc);
}

void CPU::requestRegisterWindow(u32 valueEnd, u32 frameEnd) {
	m_cop0Words[COP0_BAD_ADDRESS] = valueEnd;
	m_cop0Words[COP0_WINDOW_REQUEST] = frameEnd;
	enterException(*m_systemImage, m_cop0Words[COP0_SYSTEM_VECTOR], CPU_CAUSE_CODE_REGISTER_WINDOW, m_activeThread->currentFrame->readControl(FrameField::Pc));
}

CallFrame* CPU::enterException(
	Blua32ExecutionImage& vectorImage,
	u32 functionAddress,
	u32 causeWord,
	u32 epcWord
) {
	latchExceptionEntry(causeWord, epcWord);
	if (fixedInterruptActive()) {
		// A second synchronous fault cannot enter another detached context.
		hardHalt();
		return nullptr;
	}
	if (&vectorImage == m_systemImage && !resetBankSelected()) detachExceptionContext(0u);
	return placeExceptionVector(vectorImage, functionAddress, causeWord == CPU_CAUSE_NMI, epcWord);
}

void CPU::detachExceptionContext(u32 state) {
	m_memory.writeRamRecordPair(CPU_INTERRUPTED_CONTEXT_ADDRESS, m_activeThread->address, state);
	m_activeThread = &m_irqView;
	m_runSignals |= RunThreadSwitch | RunYield;
}

void CPU::latchExceptionEntry(u32 causeWord, u32 epcWord) {
	m_exceptionDomainWord = static_cast<u32>(m_activeExecutionDomainId);
	m_cop0Words[COP0_EPC] = epcWord;
	m_cop0Words[COP0_CAUSE] = causeWord;
	m_cop0Words[COP0_STATUS] = (m_cop0Words[COP0_STATUS] & ~CPU_STATUS_MODE_STACK_MASK)
		| ((m_cop0Words[COP0_STATUS] << 2u) & CPU_STATUS_MODE_STACK_MASK);
	m_runSignals &= ~RunYield;
}

CallFrame* CPU::placeExceptionVector(Blua32ExecutionImage& vectorImage, u32 functionAddress, bool nmi, u32 epcWord) {
	if (!readFunctionRecordOnBus(vectorImage, functionAddress, executionBusSignalsForDomain(vectorImage.executionDomainId))) {
		hardHalt();
		return nullptr;
	}
	return enterDirectFrame(FRAME_EXCEPTION | (nmi ? FRAME_NMI : 0u), epcWord);
}


CallFrame* CPU::enterDirectFrame(u32 flags, std::optional<u32> epcWord) {
	// Direct machine entry binds the sampled Function and no capture environment.
	const auto& record = m_functionRecordLatch;
	const u32 width = std::max(1u, record.maxStack);
	const int base = m_activeThread->stackTop();
	const u64 end = static_cast<u64>(base) + width;
	auto* image = record.image;
	const auto domain = image->executionDomainId;
	const bool exception = (flags & FRAME_EXCEPTION) != 0u;
	const bool boardBank = m_activeThread->address == CPU_RESET_BANK_ADDRESS;
	const u32 controls = exception ? 1u : 2u;
	if (end > MAX_THREAD_VALUE_SLOTS || (boardBank
		? end > CPU_FIXED_VALUE_COUNT || m_activeThread->frameDepth() + controls > CPU_FIXED_FRAME_COUNT
		: !m_activeThread->frameSpaceFits(end, controls))) {
		hardHalt();
		return nullptr;
	}
	const u32 address = record.address;
	auto* frame = m_activeThread->acquireFrame();
	frame->executionImage = image;
	frame->initializeControl({
		address, record.codeAddress, epcWord.value_or(record.codeAddress), frameBankWord(domain) | flags,
		0,
		base, static_cast<int>(width),
	});
	m_activeThread->setStackTop(static_cast<int>(end));
	m_activeThread->enterFrame(frame);
	latchActiveExecutionImage(domain, image);
	return frame;
}

void CPU::clearHaltAfterAcceptedInterrupt() {
	m_haltedUntilIrqFrameDepth = -1;
	m_haltedUntilIrqThreadAddress = 0u;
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

#include "machine/cpu/cpu_memory.inl"
#include "machine/cpu/cpu_control.inl"

inline CPU::GrantAdmission CPU::admitGrant(const Thread& thread, int targetDepth, int remainingCycles) const {
	const int depth = static_cast<int>(thread.frameDepth());
	if (depth <= targetDepth || (m_runSignals & (RunHardHalted | RunMemoryBlocked)) != 0u
		|| (m_haltedUntilIrqThreadAddress == thread.address && m_haltedUntilIrqFrameDepth == depth))
		return GrantAdmission::Halted;
	if ((m_runSignals & RunYield) != 0u) return GrantAdmission::RequestedYield;
	if (remainingCycles <= 0) return GrantAdmission::OutOfCycles;
	return GrantAdmission::Admitted;
}

template <bool RootBoundary, bool Instrumented>
RunResult CPU::runLoop(
	int targetDepth,
	int instructionBudget
) {
	instructionBudgetRemaining = instructionBudget;
	Thread& thread = *m_activeThread;
	const bool canInterrupt = &thread != &m_irqView;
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
	int registerTop = 0;
	int publishedTop = 0;
	CallFrame* scalarFrame = nullptr;
	// Preserve the local PC/top across ordinary dispatch. Like the dispatch
	// macros below, these transitions must not pass the locals by address.
#define PUBLISH_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		if (scalarFrame) { \
			scalarFrame->writeControl(FrameField::Pc, nextPc); \
			if (registerTop != publishedTop) scalarFrame->setTop(registerTop); \
			scalarFrame = nullptr; \
		} \
	} \
} while (0)
#define RESUME_SCALAR_FRONTIER() do { \
	if constexpr (!Instrumented) { \
		nextPc = frame->readControl(FrameField::Pc); \
		publishedTop = registerTop = frame->registerTop(); \
		scalarFrame = frame; \
	} \
} while (0)
	bool canReuseFrame = false;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	const NativeBlock* nativeBlock = nullptr;
	int nativeFirstDispatchCycles = 0;
	NativeCpuRunState nativeState(*this, targetDepth);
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
			auto admission = admitGrant(thread, RootBoundary ? 0 : targetDepth, instructionBudgetRemaining);
			if (admission == GrantAdmission::Admitted && m_pendingMemory.kind != PendingMemoryKind::None) {
				resumePendingMemoryOperation();
				admission = admitGrant(thread, RootBoundary ? 0 : targetDepth, instructionBudgetRemaining);
			}
			switch (admission) {
				case GrantAdmission::Admitted: break;
				case GrantAdmission::Halted: return RunResult::Halted;
				case GrantAdmission::RequestedYield:
					m_runSignals &= ~RunYield;
					return RunResult::Yielded;
				case GrantAdmission::OutOfCycles: return RunResult::Yielded;
			}
			frame = thread.currentFrame;
			image = frame->executionImage;
			if (image && image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);

			if constexpr (Instrumented) {
				if (canInterrupt && (m_runSignals & RunNonMaskableInterrupt) != 0u) {
					enterPendingInterrupt();
					continue;
				}
				if (canInterrupt && canAcceptMaskableInterruptLine()) {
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
					if (&thread != m_activeThread) {
						m_runSignals |= RunThreadSwitch;
						return RunResult::Yielded;
					}
					continue;
				}
			} else {
				if (canInterrupt && ((m_runSignals & RunNonMaskableInterrupt) != 0u || canAcceptMaskableInterruptLine())) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
					// The next instruction belongs to the interrupt handler; retry admission
					// for the suspended instruction after RFE instead.
					nativeState.replay.reset();
					nativeState.hotSidePc.reset();
#endif
					enterPendingInterrupt();
					if (&thread != m_activeThread) {
						m_runSignals |= RunThreadSwitch;
						return RunResult::Yielded;
					}
					continue;
				}
			}
			goto dispatch_fetch;

dispatch_fetch:
			pc = frame->readControl(FrameField::Pc);
			image = instructionImageForFrame(*frame, pc);
			if constexpr (Instrumented) {
				const auto domain = image ? image->executionDomainId : m_activeExecutionDomainId;
				if ((hookBinding.domainMask & executionDomainBit(domain)) != 0u
					&& hookBinding.hook(hookBinding.context, domain, pc)) {
					return RunResult::ExecutionStopped;
				}
			}
			if ((pc & (INSTRUCTION_BYTES - 1u)) != 0u) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD, pc);
				continue;
			}
			if (!image || (resetBankSelected() && pc >= SYSTEM_ROM_BASE + SYSTEM_ROM_SIZE)) {
				m_cop0Words[COP0_BAD_ADDRESS] = pc;
				enterInstructionFetchException(*frame, CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR, pc);
				continue;
			}
			if constexpr (!Instrumented) publishedTop = registerTop = frame->registerTop();
			pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
			decodedPage = &decodedPageForFrame(*frame, *image, pc);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
dispatch_bound_page:
			if constexpr (!Instrumented) {
				if (nativeState.hotSidePc) {
					const bool atTarget = *nativeState.hotSidePc == pc;
					nativeState.hotSidePc.reset();
					const u32 word = (pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
					if (atTarget && !decodedPage->refreshState[word]
						&& isNativeWarmDispatch(decodedPage->words[word].dispatchOp))
						prepareNativeBlock(*frame, *image, *decodedPage, pc, m_executionBusSignals);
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
			if constexpr (!Instrumented) canReuseFrame = true;
			if ((Instrumented ? (refresh & DECODED_REFRESH_DECODE) : refresh) != 0u) {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				rewritten = (refresh & DECODED_REFRESH_DECODE) && decoded->width != 0u;
#endif
				PUBLISH_SCALAR_FRONTIER();
				if (!decodeInstruction(*frame, *image, *decodedPage, pageOffset, pc, !Instrumented)) continue;
				m_lastExecutionDomainId = image->executionDomainId;
				if constexpr (!Instrumented) {
					canReuseFrame = !(decodedPage->refreshState[pageOffset] & DECODED_REFRESH_DECODE);
					publishedTop = registerTop = frame->registerTop();
				}
			}
			m_currentInstructionPc = pc;
			nextPc = pc + static_cast<u32>(decoded->width) * INSTRUCTION_BYTES;
			if constexpr (Instrumented) frame->writeControl(FrameField::Pc, nextPc);
			else scalarFrame = frame;
			lastPc = nextPc - INSTRUCTION_BYTES;
			uint8_t dispatchOp;
			if constexpr (Instrumented) {
				dispatchOp = decoded->dispatchOp == static_cast<u8>(DecodedDispatchOp::Observe)
					? decoded->dispatchOp : decoded->op;
			} else {
				dispatchOp = decoded->dispatchOp;
			}
			instructionBudgetRemaining -= decoded->baseCycles;

#define FRAME (*frame)
#define IMAGE (*image)
#define REG(index) frame->registers.get(static_cast<size_t>(index))
#define CYCLES_ADD(n) do { instructionBudgetRemaining -= (n); } while (0)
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
				PUBLISH_SCALAR_FRONTIER();
				faultRegisterExtent(*frame, decoded->requiredSlots);
				DISPATCH_CONTINUE();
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
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				// Warmth selects an execution tier for the admitted instruction.
				// It is not a guest opcode: dispatch the selected operation once.
				if (isNativeWarmDispatch(dispatchOp)) {
					const bool entry = FRAME.compilationEntry;
					FRAME.compilationEntry = rewritten || dispatchOp == static_cast<u8>(DecodedDispatchOp::NativeWarmBoundary);
					dispatchOp = decoded->op;
					// Mapped source discovery needs per-word heat, including ROM
					// entered at a previously sequential PC.
					if (entry || image->romFunctions.mappedCode || decodedPage->mapping.writeWatch.groups) {
						auto& visits = decodedPage->nativeVisits[pageOffset];
						if (visits < NATIVE_BLOCK_COMPILATION_THRESHOLD) ++visits;
						if (entry && visits == NATIVE_BLOCK_COMPILATION_THRESHOLD
							&& !(nativeState.replay && nativeState.replay->pc == pc && nativeState.replay->arithmetic)) {
							prepareNativeBlock(FRAME, IMAGE, *decodedPage, pc, m_executionBusSignals);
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
					if (replay || std::endian::native == std::endian::big || thread.stackRequiresScalar()) {
						FRAME.compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b, decoded->c);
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
					enterSynchronousException(FRAME, CPU_CAUSE_CODE_RESERVED_INSTRUCTION);
					DISPATCH_CONTINUE();
				DISPATCH_INTERNAL(Observe)
					goto dispatch_observe;
				DISPATCH_INTERNAL(FusedShlBxor)
				DISPATCH_INTERNAL(FusedShrBxor) {
					if (thread.stackRequiresScalar()) {
						dispatchOp = decoded->op;
						goto dispatch_instruction;
					}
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
					if (instructionBudgetRemaining <= 0) {
						PUBLISH_SCALAR_FRONTIER();
						DISPATCH_CONTINUE();
					}
					const u32 successorPc = nextPc;
					DecodedInstructionPage& successorPage = (successorPc & ~MAPPED_PAGE_BYTE_MASK) == pageAddress
						? *decodedPage : decodedPageForFrame(FRAME, IMAGE, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						canReuseFrame = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(
							FRAME,
							IMAGE,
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
					scalarFrame = frame;
					lastPc = successorPc
						+ ((static_cast<u32>(decoded->width) - 1u) * INSTRUCTION_BYTES);
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > frame->registers.size()) {
						PUBLISH_SCALAR_FRONTIER();
						faultRegisterExtent(*frame, decoded->requiredSlots);
						DISPATCH_CONTINUE();
					}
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
					if (thread.stackRequiresScalar()) {
						dispatchOp = decoded->op;
						goto dispatch_instruction;
					}
					const int a = decoded->a;
					const int rkB = decoded->b;
					const int rkC = decoded->c;
					const Value& addLeftValue = readRK(IMAGE, frame->registers, rkB);
					const Value& addRightValue = readRK(IMAGE, frame->registers, rkC);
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
						? *decodedPage : decodedPageForFrame(FRAME, IMAGE, successorPc);
					const u32 successorOffset = (successorPc & MAPPED_PAGE_BYTE_MASK) >> 2;
					if ((successorPage.refreshState[successorOffset]
						& DECODED_REFRESH_DECODE) != 0u) {
						canReuseFrame = false;
						PUBLISH_SCALAR_FRONTIER();
						if (!decodeInstruction(
							FRAME,
							IMAGE,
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
					scalarFrame = frame;
					lastPc = successorPc
						+ ((static_cast<u32>(decoded->width) - 1u) * INSTRUCTION_BYTES);
					instructionBudgetRemaining -= decoded->baseCycles;
					if (decoded->requiredSlots > frame->registers.size()) {
						PUBLISH_SCALAR_FRONTIER();
						faultRegisterExtent(*frame, decoded->requiredSlots);
						DISPATCH_CONTINUE();
					}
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
				PUBLISH_SCALAR_FRONTIER();
				const int nativeBudget = instructionBudgetRemaining + nativeFirstDispatchCycles;
				nativeState.enterFrame(*frame, *image, nativeBudget);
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

dispatch_rebind_frame:
			if constexpr (Instrumented) goto dispatch_continue;
			if (canReuseFrame && instructionBudgetRemaining > 0) {
				if constexpr (RootBoundary) {
					if (thread.frameDepth() == 0) return RunResult::Halted;
				} else {
					if (static_cast<int>(thread.frameDepth()) <= targetDepth) return RunResult::Halted;
				}
				// A pure frame transition can activate the depth-sensitive HALT latch.
				if (m_haltedUntilIrqThreadAddress == m_activeThread->address
					&& m_haltedUntilIrqFrameDepth == static_cast<int>(thread.frameDepth())) return RunResult::Halted;
				frame = thread.currentFrame;
				image = frame->executionImage;
				if (!image) goto dispatch_continue;
				if (image != m_activeExecutionImage) latchActiveExecutionImage(image->executionDomainId, image);

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
				pc = frame->readControl(FrameField::Pc);
				image = instructionImageForFrame(*frame, pc);
				// A function record can supply a raw unaligned code address. Leave
				// its address exception to the ordinary instruction-fetch boundary.
				if (image && (pc & (INSTRUCTION_BYTES - 1u)) == 0u
					&& (!resetBankSelected() || pc - SYSTEM_ROM_BASE < SYSTEM_ROM_SIZE)) {
					pageAddress = pc & ~MAPPED_PAGE_BYTE_MASK;
					decodedPage = &decodedPageForFrame(FRAME, *image, pc);
					if (decodedPage->nativeBlocks) {
						nativeBlock = decodedPage->nativeBlocks->entries[(pc & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES].get();
						if (nativeBlock && std::endian::native == std::endian::little && !thread.stackRequiresScalar()) {
							nativeFirstDispatchCycles = 0;
							goto dispatch_native_block;
						}
					}
					// The receiving frame and its aligned fetch page are already
					// bound, even when this entry has no native body.
					publishedTop = registerTop = FRAME.registerTop();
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
			FRAME.compilationEntry = rewritten || nativeBlockEndsBlock(decoded->op, decoded->b, decoded->c);
#endif
			// Observation precedes the original instruction's charge.
			instructionBudgetRemaining += decoded->baseCycles;
			m_instructionObserver.observe(m_instructionObserver.context, image->executionDomainId, pc, frame->registers);
			RESUME_SCALAR_FRONTIER();
			dispatchOp = decoded->op;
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
#undef CYCLES_ADD
#undef REG
#undef IMAGE
#undef FRAME
			continue;
		} catch (const OperandTrap&) {
			PUBLISH_SCALAR_FRONTIER();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
			nativeState.replay.reset();
#endif
			enterSynchronousException(*m_activeThread->currentFrame, CPU_CAUSE_CODE_TRAP);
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

RunResult CPU::runUntilDepth(int targetDepth, int instructionBudget, u32 target, CpuRunKind kind, const DeviceScheduler* deviceClock) {
	m_deviceClock = deviceClock;
	ScopeExit endClock([this] { m_deviceClock = nullptr; });
	m_runKind = kind;
	ScopeExit endGrant([this] { m_runKind = CpuRunKind::Idle; });
	if (m_unpublishedRomMask != 0u)
		throw BMSX_RUNTIME_ERROR("Installed ROM must be published before CPU execution.");
	if (target == 0u) target = m_rootView.address;
	for (;;) {
		const RunResult result = m_runUntilDepthEntry(*this, m_activeThread->address == target ? targetDepth : 0, instructionBudget);
		if ((m_runSignals & RunThreadSwitch) == 0u) return result;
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
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (auto* image = cpu.m_activeExecutionImage; image && image->nativeWarmup.entryPc
		&& cpu.admitGrant(*cpu.m_activeThread, targetDepth, instructionBudget) == GrantAdmission::Admitted
		&& cpu.m_activeThread->currentFrame->executionImage == image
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
	if (targetDepth == 0) {
		return cpu.runLoop<true, false>(targetDepth, instructionBudget);
	}
	return cpu.runLoop<false, false>(targetDepth, instructionBudget);
}

RunResult CPU::runUntilDepthInstrumented(CPU& cpu, int targetDepth, int instructionBudget) {
	if (targetDepth == 0) {
		return cpu.runLoop<true, true>(targetDepth, instructionBudget);
	}
	return cpu.runLoop<false, true>(targetDepth, instructionBudget);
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
	m_runUntilDepthEntry = binding.hook == nullptr
		? &CPU::runUntilDepthNormal
		: &CPU::runUntilDepthInstrumented;
}

ExecutionDomainId CPU::readFrameExecutionDomain(int frameIndex) const {
	return frameExecutionBank(ThreadRecord::readFrameWord(m_memory, m_activeThread->address, static_cast<u32>(frameIndex), FrameField::Flags));
}

ExecutionDomainId CPU::readLastExecutionDomain() const {
	return m_lastExecutionDomainId;
}

u32 CPU::readCurrentInstructionPc() const {
	return m_currentInstructionPc;
}

u32 CPU::readFrameFunctionAddress(int frameIndex) const {
	return ThreadRecord::readFrameWord(m_memory, m_activeThread->address, static_cast<u32>(frameIndex), FrameField::Function);
}

u32 CPU::readFramePc(int frameIndex) const {
	return ThreadRecord::readFrameWord(m_memory, m_activeThread->address, static_cast<u32>(frameIndex), FrameField::Pc);
}

u32 CPU::readFrameCallSitePc(int childFrameIndex) const {
	return ThreadRecord::readFrameWord(m_memory, m_activeThread->address, static_cast<u32>(childFrameIndex), FrameField::CallSite);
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
	const u32 thread = m_activeThread->address, index = static_cast<u32>(frameIndex);
	const auto top = static_cast<int>(ThreadRecord::readFrameWord(m_memory, thread, index, FrameField::Top) & FRAME_WINDOW_MASK);
	const auto base = static_cast<int>(ThreadRecord::readFrameWord(m_memory, thread, index, FrameField::RegisterBase) & FRAME_WINDOW_MASK);
	return std::max(top - base, 0);
}

Value CPU::readFrameRegister(int frameIndex, int registerIndex) const {
	const u32 thread = m_activeThread->address;
	const auto index = static_cast<u32>(frameIndex);
	const u32 origin = ThreadRecord::readFrameWord(m_memory, thread, index, FrameField::StackBase) & FRAME_WINDOW_MASK;
	const u32 base = origin + (ThreadRecord::readFrameWord(m_memory, thread, index, FrameField::RegisterBase) & FRAME_WINDOW_MASK);
	const auto layout = ThreadRecord::storageLayout(m_memory, thread);
	return layout.slots(m_memory, base + static_cast<u32>(registerIndex) >= layout.valueCapacity).get(base + static_cast<u32>(registerIndex));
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

void CPU::writeFrameCallSitePc(int childFrameIndex, u32 pc) {
	m_activeThread->frameAtDepth(static_cast<size_t>(childFrameIndex))->writeControl(FrameField::CallSite, pc);
}


// end repeated-sequence-acceptable

} // namespace bmsx
