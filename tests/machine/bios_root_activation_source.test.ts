import { STOCK_FRAME_OPEN_HEAD } from '../../toolchain/ts/firmware/stock_upvalue';
import { StockThreadField } from '../../toolchain/ts/firmware/stock_thread';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FRAME_CONTROL_BYTES, FrameField } from '../../machine/ts/machine/cpu/call_state';
import { ThreadField } from '../../machine/ts/machine/cpu/thread_record';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_RECORD_SIZE,
	BLUA32_FUNCTION_RESERVED_OFFSET, BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { LuaSemanticWorkspace } from '../../toolchain/ts/lua/semantic/model';
import { StructTypes } from '../../toolchain/ts/lua/static/struct_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

const port = 'machine/bios/kernel/root_activation.lua';
test('authored System root uses the physical Function, Frame and Thread fields', () => {
	const workspace = new LuaSemanticWorkspace(createPathModuleBindingsFixture([port]));
	const { chunk } = workspace.updateFile(port, readFileSync(port, 'utf8'));
	const types = new StructTypes(workspace.getSnapshot(), { value: () => undefined, storage: () => undefined });
	const layouts = [
		['system_entry_record', BLUA32_FUNCTION_RECORD_SIZE, {
			code: BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, code_size: BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET,
			formals: BLUA32_FUNCTION_NUM_PARAMS_OFFSET, maximum: BLUA32_FUNCTION_MAX_STACK_OFFSET,
			flags: BLUA32_FUNCTION_FLAGS_OFFSET, captures: BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
			capture_count: BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, reserved: BLUA32_FUNCTION_RESERVED_OFFSET,
		}],
		['initial_frame', FRAME_CONTROL_BYTES, {
			fn: FrameField.Function, call_site: FrameField.CallSite, open_head: STOCK_FRAME_OPEN_HEAD, flags: FrameField.Flags, pc: FrameField.Pc,
			top: FrameField.Top,
			stack_base: FrameField.StackBase, stack_capacity: FrameField.StackCapacity,
		}],
		['activation_thread', ThreadField.FrameBlock + 4, {
			status: StockThreadField.Status, stack_top: ThreadField.StackTop, stack_block: ThreadField.StackBlock, stack_capacity: ThreadField.StackCapacity,
			frame_depth: ThreadField.FrameDepth, frame_block: ThreadField.FrameBlock,
		}],
	] as const;
	for (const [name, size, fields] of layouts) {
		const layout = types.resolve(port, { name, arrayLengths: [], span: chunk.body.get(0).span }).struct!;
		assert.equal(layout.size, size, name);
		for (const [field, offset] of Object.entries(fields)) assert.equal(layout.fields.get(field)?.offset, offset, `${name}.${field}`);
	}
});
