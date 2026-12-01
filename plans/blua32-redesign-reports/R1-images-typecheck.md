# R1 image/tooling — gerichte typecheck

```text
R1 image/tooling gerichte typecheck

Uitvoering: npm run test:exec -- node node_modules/typescript/bin/tsc --project <temporary-config> --noEmit
Onder bestaande cgroupwrapper; memory.max 8589934592.
Config extends tsconfig.base.json, noEmit true, include []. Files:
- tests/rompacker/managed_record_metadata.test.ts
- tests/rompacker/managed_record_native_images.test.ts
- tests/rompacker/managed_record_sources.test.ts
- tests/studio/managed_record_inspection.test.ts
- tests/studio/managed_record_fault.test.ts
- tests/conformance/symbols/run.ts
- machine/ts/glsl.d.ts

Exit 2. Nul diagnostics in de zes proefowners; 27 in onderstaande geïmporteerde bestaande helperowners.
De volledige ROMpack-productietypecheck (tsc --project toolchain/ts/rompack --noEmit) eindigde afzonderlijk met exit 0.

tests/helpers/captured_closure_reference.ts(11,10): error TS2305: Module '"../../machine/ts/machine/cpu/errors"' has no exported member 'LUA_OUT_OF_MEMORY_SIGNAL'.
tests/helpers/captured_closure_reference.ts(12,15): error TS2305: Module '"../../machine/ts/machine/cpu/execution_image"' has no exported member 'Blua32FunctionRecordLatch'.
tests/helpers/captured_closure_reference.ts(60,22): error TS2339: Property 'openUpvalueHead' does not exist on type 'CallFrame'.
tests/helpers/captured_closure_reference.ts(74,19): error TS2339: Property 'openUpvalueHead' does not exist on type 'CallFrame'.
tests/helpers/captured_closure_reference.ts(82,28): error TS2339: Property 'openUpvalueHead' does not exist on type 'CallFrame'.
tests/helpers/captured_closure_reference.ts(113,29): error TS2339: Property 'captureCount' does not exist on type 'CallFrame'.
tests/helpers/captured_closure_reference.ts(114,27): error TS2339: Property 'captureAddress' does not exist on type 'CallFrame'.
tests/helpers/cpu_execution.ts(44,21): error TS2339: Property 'activeThread' does not exist on type 'CPU'.
tests/helpers/cpu_test_harness.ts(31,19): error TS2339: Property 'getFrameDepth' does not exist on type 'CPU'.
tests/helpers/cpu_test_harness.ts(37,6): error TS2339: Property 'readCompletionValues' does not exist on type 'CPU'.
tests/helpers/cpu_test_harness.ts(43,6): error TS2339: Property 'beginCompletionCall' does not exist on type 'CPU'.
tests/helpers/native_heap/gc_heap.ts(14,54): error TS6133: 'ThreadField' is declared but its value is never read.
tests/helpers/native_heap/gc_heap.ts(19,10): error TS2305: Module '"../../../machine/ts/machine/cpu/errors"' has no exported member 'LUA_OUT_OF_MEMORY_SIGNAL'.
tests/helpers/native_heap/gc_heap.ts(412,67): error TS2339: Property 'Closure' does not exist on type 'typeof FrameField'.
tests/helpers/native_heap/lua_heap.ts(4,10): error TS2305: Module '"../../../machine/ts/machine/cpu/errors"' has no exported member 'LUA_OUT_OF_MEMORY_SIGNAL'.
tests/helpers/native_heap/thread_record.ts(7,10): error TS2305: Module '"../../../machine/ts/machine/cpu/call_state"' has no exported member 'FRAME_COMPLETION'.
tests/helpers/native_heap/thread_record.ts(7,10): error TS6133: 'FRAME_COMPLETION' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(7,49): error TS6133: 'FRAME_EXCEPTION' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(7,97): error TS6133: 'frameExecutionBank' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(7,117): error TS2305: Module '"../../../machine/ts/machine/cpu/call_state"' has no exported member 'frameCaptureCount'.
tests/helpers/native_heap/thread_record.ts(7,117): error TS6133: 'frameCaptureCount' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(10,1): error TS6133: 'BIOS_FAULT_INVALID_ARGUMENT' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(12,1): error TS6133: 'Closure' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(13,1): error TS6133: 'Upvalue' is declared but its value is never read.
tests/helpers/native_heap/thread_record.ts(14,1): error TS6192: All imports in import declaration are unused.
tests/helpers/native_heap/thread_record.ts(15,1): error TS6133: 'integerOperand' is declared but its value is never read.
tests/helpers/native_heap/upvalue_record.ts(3,15): error TS6133: 'Value' is declared but its value is never read.
```
