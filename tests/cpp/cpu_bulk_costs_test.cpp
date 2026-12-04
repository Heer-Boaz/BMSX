#include "common/utf8.h"
#include "machine/cpu/cpu.h"
#include "machine/common/numeric.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "machine/scheduler/device.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/memory_map.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"

#include <algorithm>
#include <array>
#include <stdexcept>
#include <string>

using namespace bmsx;

namespace {
struct CpuMachine {
 test::Blua32TestRom rom;
 Memory memory;
 IrqController irq;
 ExecutionAddressSpace addresses;
 CPU cpu;
 CpuMachine(const test::Blua32TestImage& image, bool scalar)
  : rom(test::encodeBlua32TestRom(RomImageDomain::System, image))
  , memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes)
  , irq(memory), addresses(memory), cpu(memory, irq, addresses) {
  cpu.reset();
  if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
 }
 void warm(bool scalar) {
  cpu.runUntilDepth(0, 10000);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
  if (!scalar) {
   auto& page = *cpu.activeThread()->frameAtDepth(0)->decodedPage;
   const u32 entry = (rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
   test::waitForNativeEntry(cpu, page, entry);
   if (!page.nativeBlocks->entry(entry)) throw std::runtime_error("table-write entry must be adopted before testing its allocating miss");
  }
#endif
 }
 void restart() {
  cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
 }
};

void writeRoutes(bool scalar) {
 for (const auto op : {OpCode::SETT, OpCode::SETI, OpCode::SETFIELD, OpCode::CALL}) {
  test::Blua32TestImage image;
  image.text.resize(2 * INSTRUCTION_BYTES);
  writeInstruction(image.text, 0, static_cast<u8>(op), 0, op == OpCode::SETFIELD ? 0 : op == OpCode::CALL ? 4 : 1, op == OpCode::CALL ? 1 : 2);
  writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 62, 255);
  image.constants = {std::string{"field"}};
  image.functions = {{.firstWord=0, .wordCount=2, .maxStack=5}};
  CpuMachine machine(image, scalar);
  auto& cpu = machine.cpu;
  auto* frame = cpu.activeThread()->frameAtDepth(0);
  auto r = frame->registers;
  const bool integer = op == OpCode::SETI;
  const Value key = integer ? valueInteger(1) : valueString(cpu.stringPool().intern("field"));
  auto prepare = [&](int array, int hash) {
   auto table = cpu.createTable(array, hash);
   if (op == OpCode::CALL) {
    r.set(0, cpu.createBuiltinFunction(BuiltinFunctionId::RawSet)); r.set(1, valueTable(table.address())); r.set(2, key); r.set(3, valueInteger(73));
   } else {
    r.set(0, valueTable(table.address())); r.set(1, key); r.set(2, valueInteger(73));
   }
   return table;
  };
  prepare(integer ? 1 : 0, integer ? 0 : 1); machine.warm(scalar);
  auto table = prepare(0, 0); machine.restart();
  const int base = BASE_CYCLES[static_cast<u8>(op)] + (op == OpCode::CALL ? 1 : 0);
  if (cpu.runUntilDepth(0, base) != RunResult::Yielded || cpu.instructionBudgetRemaining != 0
   || frame->readControl(bmsx::FrameField::Pc) != machine.rom.textAddress + INSTRUCTION_BYTES || table.get(key) != valueInteger(73))
   throw std::runtime_error("table insertion charges its fixed semantic miss independently of growth");
  for (const int hash : {8, 1024}) for (auto kind : {CpuRunKind::Direct, CpuRunKind::Scheduled}) {
   auto full = prepare(integer ? 0 : 512, hash);
   for (int i = 1; i <= hash; ++i) full.setInteger(-i, valueInteger(i));
   for (const int payload : {73, 91}) {
    r.set(op == OpCode::CALL ? 3 : 2, valueInteger(payload));
    machine.restart();
    const int grant = 1;
    const auto result = cpu.runUntilDepth(0, grant, 0u, kind);
    const bool jumped = frame->readControl(FrameField::Pc) == machine.rom.textAddress;
    if (result != RunResult::Yielded
     || cpu.instructionBudgetRemaining != grant - base - (jumped ? BASE_CYCLES[static_cast<u8>(OpCode::JMP)] : 0)
     || (jumped ? scalar || op == OpCode::CALL : frame->readControl(FrameField::Pc) != machine.rom.textAddress + INSTRUCTION_BYTES))
     throw std::runtime_error("only the write and any completed loop jump are charged");
    if (full.get(key) != valueInteger(payload)) throw std::runtime_error("lost triggering assignment");
    for (int i = 1; i <= hash; ++i) if (full.getInteger(-i) != valueInteger(i)) throw std::runtime_error("lost hash entry");
   }
  }
 }
}

void shrinkSparseArray(bool scalar, int prefix) {
 test::Blua32TestImage image;
 image.text.resize(2 * INSTRUCTION_BYTES);
 writeInstruction(image.text, 0, static_cast<u8>(OpCode::SETT), 0, 1, 2);
 writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
 image.functions = {{.firstWord=0, .wordCount=2, .maxStack=3}}; image.systemGlobalNames={"shrinking"};
 CpuMachine machine(image, scalar);
 auto& cpu = machine.cpu;
 constexpr int old = 2047;
 auto table = cpu.createTable(old,128);
 const u32 child = cpu.createTable().address();
 cpu.setSystemGlobalByKey(cpu.stringPool().intern("shrinking"), valueTable(table.address()));
 const auto value = [](int i) { return i%3 ? valueInteger(-i) : valueBool(false); };
 for (int i=-128; i<=old; ++i) if (i && (i<=prefix || !(i%16))) table.setInteger(i,value(i));
 table.setInteger(old - 15, valueTable(child));
 auto& frame = *cpu.activeThread()->currentFrame;
 frame.registers.set(0, valueTable(table.address())); frame.registers.set(1, valueInteger(old + 1)); frame.registers.set(2, valueInteger(73)); frame.setTop(3);
 const auto before = cpu.captureRuntimeState();
 const auto ram = machine.memory.captureSaveState();
 for (const bool replay : {false, true}) {
  if (replay) { machine.memory.restoreSaveState(ram); cpu.restoreRuntimeState(before); }
  if (!isNil(table.getInteger(old + 1)) || cpu.runUntilDepth(0, 1, 0, CpuRunKind::Scheduled) != RunResult::Yielded
   || cpu.instructionBudgetRemaining != 1 - BASE_CYCLES[static_cast<u8>(OpCode::SETT)]) throw std::runtime_error("store must retire at its tariff");
  cpu.collectHeap();
  if (cpu.gcHeap().tableRecordAddress(child) != child || table.getInteger(old + 1) != valueInteger(73))
   throw std::runtime_error("lost a live reference or the triggering mapping");
  for (int i = -128; i <= old; ++i) {
   const auto expected = i == old - 15 ? valueTable(child) : i && (i <= prefix || !(i % 16)) ? value(i) : valueNil();
   if (!valuesEqual(table.getInteger(i), expected)) throw std::runtime_error("lost sparse mapping");
  }
 }
}

void publishRawStoreBeforeReturning(bool protectedCall, bool dense) {
 test::Blua32TestImage image;
 image.text.resize(2 * INSTRUCTION_BYTES);
 writeInstruction(image.text, 0, static_cast<u8>(OpCode::CALL), 0, protectedCall ? 5 : 4, 17);
 writeInstruction(image.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
 image.functions = {{.firstWord=0, .wordCount=2, .maxStack=5}};
 CpuMachine m(image, true);
 auto& cpu = m.cpu;
 auto table = cpu.createTable(dense ? 2048 : 0, dense ? 0 : 256);
 const auto key = dense ? valueInteger(2049) : valueString(cpu.stringPool().intern("new"));
 for (int i = 1; i <= (dense ? 2048 : 256); ++i) table.setInteger(dense ? i : -i, valueInteger(i));
 auto* frame = cpu.activeThread()->currentFrame;
 const int a = protectedCall ? 1 : 0;
 if (protectedCall) frame->registers.set(0, valueBuiltinFunction(BuiltinFunctionId::PCall));
 frame->registers.set(a, valueBuiltinFunction(BuiltinFunctionId::RawSet));
 frame->registers.set(a+1, valueTable(table.address()));
 frame->registers.set(a+2, key); frame->registers.set(a+3, valueInteger(9));
 frame->setTop(a + 4);
 if (cpu.runUntilDepth(0, 1, 0, CpuRunKind::Scheduled) != RunResult::Yielded
  || table.get(key) != valueInteger(9) || frame->registers.get(a) != valueTable(table.address())
  || (protectedCall && !valuesEqual(frame->registers.get(0), valueBool(true))) || !isNil(frame->registers.get(15)))
  throw std::runtime_error("rawset returns its target and pads its result after publishing the mapping");
}

void rebuildWork(bool scalar) {
 for (const std::string scenario : {"array-growth", "hash-to-array", "array-to-hash", "mixed", "same-capacity", "weak-collection", "failed-growth"}) {
  test::Blua32TestImage image;
  image.text.resize(33 * INSTRUCTION_BYTES);
  writeInstruction(image.text, 0, static_cast<u8>(OpCode::SETT), 0, 1, 2);
  writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 62, 255);
  writeInstruction(image.text, 32, static_cast<u8>(OpCode::HALT), 0, 0, 0);
  image.functions = {{.firstWord=0, .wordCount=2, .maxStack=5}, {.firstWord=32, .wordCount=1}};
  image.exceptionFunctionIndex = 1;
  CpuMachine machine(image, scalar);
  auto& cpu = machine.cpu;
  auto* frame = cpu.activeThread()->frameAtDepth(0);
  auto r = frame->registers;
  r.set(0, valueTable(cpu.createTable(0, 1).address())); r.set(1, valueString(cpu.stringPool().intern("warm"))); r.set(2, valueInteger(73));
  machine.warm(scalar);
  const Value field = valueString(cpu.stringPool().intern("field")), other = valueString(cpu.stringPool().intern("other"));
  const int array = scenario == "array-growth" ? 2 : scenario == "array-to-hash" ? 8 : scenario == "mixed" ? 4 : 0;
  const int hash = scenario == "hash-to-array" || scenario == "mixed" || scenario == "same-capacity" || scenario == "weak-collection" ? 2 : scenario == "failed-growth" ? 1024 : 0;
  auto table = cpu.createTable(array, hash);
  r.set(0, valueTable(table.address())); r.set(2, valueInteger(73)); frame->writeControl(bmsx::FrameField::Top, 5);
  if (scenario == "array-growth") {
   table.setInteger(1, valueInteger(11)); table.setInteger(2, valueInteger(22)); r.set(1, valueInteger(3));
  } else if (scenario == "hash-to-array") {
   table.setInteger(1, valueInteger(11)); table.setInteger(3, valueInteger(33)); r.set(1, valueInteger(2));
  } else if (scenario == "array-to-hash") {
   table.setInteger(8, valueInteger(88)); r.set(1, valueInteger(9));
  } else if (scenario == "mixed") {
   table.setInteger(1, valueInteger(11)); table.setInteger(4, valueInteger(44)); table.set(field, valueInteger(55)); table.set(other, valueInteger(66));
   r.set(1, valueInteger(9));
  } else if (scenario == "same-capacity") {
   table.set(field, valueInteger(55)); table.set(other, valueInteger(66)); table.set(other, valueNil());
   r.set(1, valueString(cpu.stringPool().intern("third")));
  } else if (scenario == "weak-collection") {
   auto mode = cpu.createTable(0, 1);
   mode.setStringKey(cpu.stringPool().intern("__mode"), valueString(cpu.stringPool().intern("v"))); table.setMetatableAddress(mode.address());
   table.set(field, valueTable(cpu.createTable().address())); table.set(other, valueTable(cpu.createTable().address()));
   r.set(1, valueString(cpu.stringPool().intern("third")));
   while (cpu.gcHeap().phase() != GcPhase::Atomic) cpu.stepHeap(valueNil(), valueNil(), valueNil());
   const auto bytes = cpu.luaHeap().usedBytes();
   cpu.luaHeap().setCollectionTarget(bytes);
  } else {
   for (int i = 0; i < 1024; ++i) table.set(valueFloat(i + 0.5f), valueInteger(i));
   r.set(1, valueFloat(1024.5f));
   const int retainedSlots = static_cast<int>((cpu.luaHeap().capacity() - cpu.luaHeap().usedBytes() - 20 * HEAP_PAGE_SIZE) / 5);
   r.set(4, valueTable(cpu.createTable(retainedSlots).address()));
   cpu.collectHeap();
   cpu.luaHeap().setCollectionTarget(cpu.luaHeap().capacity());
   // No contiguous replacement backing even after collection.
   while (cpu.heapAllocator().allocate(4088u, true) != 0) { /* fixture-owned RAM */ }
  }
  const Value key = r.get(1); machine.restart();
  const auto result = cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::SETT)]);
  const int recoveryCost = scenario == "failed-growth" ? GC_WORK_WORD_CYCLES * static_cast<int>(
   machine.memory.readRamRecordWord(cpu.heapAllocator().managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_LAST_EPOCH_WORK)) : 0;
  if (result != RunResult::Yielded || cpu.instructionBudgetRemaining != -recoveryCost
   || frame->readControl(bmsx::FrameField::Pc) != machine.rom.textAddress + (scenario == "failed-growth" ? 0u : INSTRUCTION_BYTES))
   throw std::runtime_error("table rebuild charges its fixed semantic miss and emergency collection: " + scenario);
  if (scenario == "failed-growth") {
   if (cpu.readLuaFaultReasonWord() != LUA_FAULT_REASON_OUT_OF_MEMORY || !isNil(table.get(key)) || table.get(valueFloat(0.5f)) != valueInteger(0))
    throw std::runtime_error("failed replacement does not mutate mappings");
  } else {
   if (table.get(key) != valueInteger(73)) throw std::runtime_error("rebuild lost its inserted mapping");
   if (scenario == "weak-collection") {
    if (!cpu.gcHeap().finalMarkPending() || isNil(table.get(field)) || isNil(table.get(other)))
     throw std::runtime_error("rebuild does not enter a pending final collection inside the store");
    cpu.gcHeap().finishFinalMark();
    if (cpu.instructionBudgetRemaining != 0 || !isNil(table.get(field)) || !isNil(table.get(other)) || table.get(key) != valueInteger(73))
     throw std::runtime_error("final collection sees the migrated weak entries and charges no guest grant");
   }
  }
 }
}
void hostGrantScratch(bool scalar) {
 test::Blua32TestImage image;
 image.text.resize(INSTRUCTION_BYTES);
 writeInstruction(image.text, 0, static_cast<u8>(OpCode::SETT), 0, 1, 2);
 image.functions = {{.firstWord=0, .wordCount=1, .maxStack=3}};
 CpuMachine machine(image, scalar);
 auto& cpu = machine.cpu;
 DeviceScheduler scheduler(cpu); scheduler.setNowCycles(73);
 auto* frame = cpu.activeThread()->frameAtDepth(0);
 auto table = cpu.createTable();
 const Value key = valueString(cpu.stringPool().intern("field"));
 frame->registers.set(0, valueTable(table.address())); frame->registers.set(1, key); frame->registers.set(2, valueInteger(91)); frame->writeControl(bmsx::FrameField::Top, 3);
 cpu.instructionBudgetRemaining = 29; table.set(key, valueInteger(37));
 if (cpu.instructionBudgetRemaining != 29 || scheduler.currentNowCycles() != 73)
  throw std::runtime_error("host storage work must not advance machine time");
 const auto saved = cpu.captureRuntimeState();
 cpu.instructionBudgetRemaining = -99;
 if (cpu.captureRuntimeState() != saved)
  throw std::runtime_error("grant scratch is not checkpoint state");
 cpu.restoreRuntimeState(saved);
 if (cpu.instructionBudgetRemaining != -99 || scheduler.currentNowCycles() != 73)
  throw std::runtime_error("restore does not price reconstructed storage");
 if (cpu.runUntilDepth(0, 1) != RunResult::Yielded || cpu.instructionBudgetRemaining != 1 - BASE_CYCLES[static_cast<u8>(OpCode::SETT)]
  || asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap()).get(key) != valueInteger(91))
  throw std::runtime_error("the next execution owns a fresh grant");
}
} // namespace

int main() {
 for (const bool scalar : {false, true}) {
  {
   test::Blua32TestImage image;
   image.text.resize(3 * INSTRUCTION_BYTES);
   writeInstruction(image.text, 0, static_cast<u8>(OpCode::CALL), 0, 3, 0);
   writeInstruction(image.text, 1, static_cast<u8>(OpCode::K1), 7, 0, 0);
   writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 61, 255);
   image.functions = {{.firstWord=0, .wordCount=3, .maxStack=8}};
   for (const auto& primitive : LUA_BOOT_PRIMITIVES) image.systemGlobalNames.emplace_back(primitive.name);
   const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
   Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
   IrqController irq(memory);
   ExecutionAddressSpace addresses(memory);
   CPU cpu(memory, irq, addresses);
   cpu.reset();
   if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
   cpu.installBootPrimitives();
   const Value next = cpu.getSystemGlobalByKey(cpu.stringPool().intern("__bmsx_next"));
   auto* frame = cpu.activeThread()->frameAtDepth(0);
   const int grant = BASE_CYCLES[static_cast<u8>(OpCode::CALL)] + 1;
   const auto runNext = [&](TableRecord table, Value after, int count) {
    cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
    frame->registers.set(0, next);
    frame->registers.set(1, valueTable(table.address()));
    frame->registers.set(2, after);
    frame->registers.set(7, valueInteger(91));
    if (cpu.runUntilDepth(0, grant) != RunResult::Yielded
        || cpu.instructionBudgetRemaining != -count)
     throw std::runtime_error("NEXT charges only the primitive and result placement");
    if (static_cast<bmsx::i32>(frame->readControl(bmsx::FrameField::Top)) != count)
     throw std::runtime_error("NEXT success returns two values and exhaustion returns one nil");
    if (frame->readControl(bmsx::FrameField::Pc) != rom.textAddress + INSTRUCTION_BYTES || frame->registers.get(7) != valueInteger(91))
     throw std::runtime_error("NEXT finishes the admitted primitive but stops before the next guest instruction");
    const Value key = frame->registers.get(0);
    if (count == 1 && !isNil(key)) throw std::runtime_error("next returns nil on exhaustion");
    return canonicalTableKey(key);
   };
   auto warm = cpu.createTable();
   for (int repeat = 0; repeat < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++repeat)
    runNext(warm, valueNil(), 1);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
   if (!scalar) {
    test::waitForNativeEntry(cpu, *frame->decodedPage, (rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
    const auto& block = frame->decodedPage->nativeBlocks->entry((rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
    if (!block) throw std::runtime_error("NEXT call entry was not warmed");
   }
#endif
   for (const auto [array, hash] : {std::array{5, 0}, std::array{0, 3}, std::array{5, 3}}) {
    auto empty = cpu.createTable(array, hash);
    for (int repeat = 0; repeat < 3; ++repeat) runNext(empty, valueNil(), 1);
   }
   for (bool array : {false, true}) {
    auto t = cpu.createTable(array ? 64 : 0, array ? 0 : 64);
    const Value a = array ? valueInteger(3) : valueString(cpu.stringPool().intern("sparse"));
    const Value b = array ? valueInteger(63) : valueBool(false);
    t.set(a, valueInteger(33)); t.set(b, valueBool(false));
    Value after = valueNil();
    for (int i = 0; i < 2; ++i) {
     const Value key = runNext(t, after, 2);
     if ((key != a && key != b) || key == after || !valuesEqual(frame->registers.get(1), key == a ? valueInteger(33) : valueBool(false)))
      throw std::runtime_error("next must return each remaining live mapping, in either order");
     t.set(key, valueNil()); after = key;
    }
    runNext(t, after, 1);
   }
  }
  if (scalar) for (bool dense : {false, true}) { publishRawStoreBeforeReturning(false, dense); publishRawStoreBeforeReturning(true, dense); }
  writeRoutes(scalar);
  shrinkSparseArray(scalar,0); shrinkSparseArray(scalar,256);
  rebuildWork(scalar);
  hostGrantScratch(scalar);
  for (const auto [array, hash] : {std::array{0, 0}, std::array{63, 0}, std::array{0, 63}, std::array{9, 33}}) {
   test::Blua32TestImage image;
   image.text.resize(2 * INSTRUCTION_BYTES);
   writeInstruction(image.text, 0, static_cast<u8>(OpCode::NEWT), 0, array, hash);
   writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 62, 255);
   image.functions = {{.firstWord=0, .wordCount=2, .maxStack=1}};
   const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
   Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
   IrqController irq(memory);
   ExecutionAddressSpace addresses(memory);
   CPU cpu(memory, irq, addresses);
   cpu.reset();
   if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
   cpu.runUntilDepth(0, 20000);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
   if (!scalar) {
    test::waitForNativeEntry(cpu, *cpu.activeThread()->frameAtDepth(0)->decodedPage, (rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
    const auto& block = cpu.activeThread()->frameAtDepth(0)->decodedPage->nativeBlocks->entry((rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES);
    if (!block) throw std::runtime_error("allocation path was not warmed");
   }
#endif
   cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
   const int grant = BASE_CYCLES[static_cast<u8>(OpCode::NEWT)];
   if (cpu.runUntilDepth(0, grant) != RunResult::Yielded || cpu.instructionBudgetRemaining != 0)
    throw std::runtime_error("NEWT must charge its fixed cost independently of the reservation");
   if (cpu.activeThread()->frameAtDepth(0)->readControl(bmsx::FrameField::Pc) != rom.textAddress + INSTRUCTION_BYTES || !valueIsTable(cpu.readFrameRegister(0, 0)))
    throw std::runtime_error("an exact grant must stop after creating the table and before the next instruction");
   asTable(cpu.readFrameRegister(0, 0), cpu.gcHeap()).forEachEntry([](Value, Value) { throw std::runtime_error("new table contains a mapping"); });
  }
 }
}
