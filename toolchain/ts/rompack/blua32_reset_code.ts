import { writeLE32 } from '../../../machine/ts/common/endian';
import { BLUA32_FUNCTION_CODE, BLUA32_FUNCTION_FLAGS_OFFSET, BLUA32_IMAGE_MAPPED_CODE_FLAG } from '../../../machine/ts/spec/blua32/image_format';
import { CPU_EXCEPTION_VALUE_COUNT, CPU_FIXED_VALUE_COUNT } from '../../../machine/ts/spec/bmsx/memory_map';
import { deriveBlua32FixedStack } from './blua32_fixed_stack';
import type { Blua32ImageLayout } from './blua32_image';

export function bindBlua32CodeFunctions(image: Blua32ImageLayout, targets: Iterable<number>): void {
	for (const index of targets) {
		const target = image.functions[index];
		if (target.upvalues.length !== 0)
			throw new Error('An immutable System call target cannot have captures.');
		target.flags |= BLUA32_FUNCTION_CODE;
		writeLE32(image.bytes, target.address - image.address + BLUA32_FUNCTION_FLAGS_OFFSET, target.flags);
	}
}

// Called after immutable System code and operands are linked. The linker
// derives the required storage from the real reachable vector bodies,
// not from firmware module names.
export function linkBlua32ResetCode(
	image: Blua32ImageLayout, reset: number, irq: number, exception: number, detached: readonly (number | undefined)[],
): void {
	if ((image.header.flags & BLUA32_IMAGE_MAPPED_CODE_FLAG) !== 0)
		throw new Error('A direct System vector must execute immutable System ROM.');
	const resetSize = deriveBlua32FixedStack(image, [reset], { reset, exceptionVectors: new Set(), interruptible: true });
	if (resetSize.valueSlots > CPU_FIXED_VALUE_COUNT)
		throw new Error(`System reset requires ${resetSize.valueSlots} register slots, beyond the reset backing.`);
	for (const vector of new Set([irq, exception, ...detached])) {
		if (vector === undefined) continue;
		const size = deriveBlua32FixedStack(image, [vector], {
			exceptionVectors: new Set([vector]), interruptible: false,
		});
		if (size.valueSlots > CPU_EXCEPTION_VALUE_COUNT)
			throw new Error(`System vector 0x${image.functions[vector].address.toString(16)} requires ${size.valueSlots} register slots, beyond the initial exception backing.`);
	}
	bindBlua32CodeFunctions(image, [irq]);
}
