import type { RectBounds } from 'bmsx-common/rect';

export type CodeHoverTooltip = {
	readonly contentLines: readonly string[];
	readonly lineWidths: readonly number[];
	readonly row: number;
	readonly startColumn: number;
	readonly endColumn: number;
	scrollOffset: number;
	visibleLineCount: number;
	readonly bubbleBounds: RectBounds;
};
