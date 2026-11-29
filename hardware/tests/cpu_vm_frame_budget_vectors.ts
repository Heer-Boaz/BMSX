// Nested link jumps reuse a hardware window. Software chooses which registers
// to preserve; neither jump allocates an activation or decodes arguments.
import assert from 'node:assert/strict';
import { linkRawTestSystemBlua32, createTestSystemCpu } from '../../tests/helpers/blua32';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES, RegisterJumpMode, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { valueInteger } from '../../machine/ts/machine/cpu/value';

const text = new Uint8Array(5 * INSTRUCTION_BYTES);
writeInstruction(text, 0, OpCode.JAL, 0, 0, 1); // outer, link in r0
writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255); // repeat
writeInstruction(text, 2, OpCode.JAL, 1, 0, 1); // inner, link in r1
writeInstruction(text, 3, OpCode.JREG, 0, 0, RegisterJumpMode.Jump);
writeInstruction(text, 4, OpCode.JREG, 1, 0, RegisterJumpMode.Jump);
const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 2 }] });
const { cpu } = createTestSystemCpu(image);
const entry = image.image.functions[0].codeAddress;
const frame = cpu.activeThread.currentFrame!, stackTop = cpu.activeThread.stackTop;
cpu.runUntilDepth(0, 20000);
assert.equal(cpu.captureRuntimeState().hardHalted, false);
assert.equal(cpu.getFrameDepth(), 1);
assert.equal(cpu.activeThread.currentFrame, frame);
assert.equal(cpu.activeThread.stackTop, stackTop);
assert.equal(frame.registerBase, 0);
assert.equal(cpu.readFrameRegister(0, 0), valueInteger(entry + INSTRUCTION_BYTES));
assert.equal(cpu.readFrameRegister(0, 1), valueInteger(entry + 3 * INSTRUCTION_BYTES));
process.stdout.write('PASS: nested JAL/JREG retain both link words without allocating a hardware frame\n');
