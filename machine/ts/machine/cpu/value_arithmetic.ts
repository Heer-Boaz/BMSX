import { OPERAND_TRAP } from './errors';
import { valueToInteger, type Value } from './value';

export function integerOperand(value: Value): number {
	const integer = valueToInteger(value);
	if (integer === null) throw OPERAND_TRAP;
	return integer;
}
