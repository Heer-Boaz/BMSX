import { MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';

export const GC_COLOR_OFFSET = 1;
export const GC_GRAY = 2;
export const GC_BLACK = 3;
export const GC_RECORD_SHIFT = 3;
export const GC_RECORD_ALIGNMENT = 1 << GC_RECORD_SHIFT;
export const GC_RECORD_MASK = MAIN_RAM_SIZE - GC_RECORD_ALIGNMENT;
export const GC_RECORD_LINK = 4;
export const GC_OBJECT_PREFIX = GC_RECORD_ALIGNMENT;
export const GC_OBJECT_LINK_BEFORE = 4;
