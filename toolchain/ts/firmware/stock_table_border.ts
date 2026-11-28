import type { TableRecords } from '../../../machine/ts/machine/cpu/table';
import { isNil } from '../../../machine/ts/machine/cpu/value';

const TABLE_MAX_ARRAY_INDEX = 0x7fffffff;

// Inspect the stock firmware's raw border without invoking __len or updating its RAM hint.
export function inspectStockTableBorder(tables: TableRecords, record: number): number {
	let low = tables.lengthHint(record), high: number;
	if (low !== 0 && isNil(tables.getInteger(record, low))) { high = low; low = 0; }
	else if (low === TABLE_MAX_ARRAY_INDEX) return low;
	else {
		if (isNil(tables.getInteger(record, low + 1))) return low;
		++low;
		high = Math.min(low * 2, TABLE_MAX_ARRAY_INDEX);
		while (low !== TABLE_MAX_ARRAY_INDEX && !isNil(tables.getInteger(record, high))) {
			low = high;
			high = Math.min(low * 2, TABLE_MAX_ARRAY_INDEX);
		}
	}
	while (high - low > 1) {
		const middle = low + ((high - low) >>> 1);
		if (!isNil(tables.getInteger(record, middle))) low = middle; else high = middle;
	}
	return low;
}
