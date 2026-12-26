import type { RectBounds } from 'bmsx-common/rect';

export type VideoOutputBounds = {
	width: number;
	height: number;
	left: number;
	top: number;
};

export const enum DisplayPointMappingResult {
	Invalid,
	Outside,
	Inside,
}

export function mapDisplayPointToViewport(
	bounds: VideoOutputBounds,
	viewportWidth: number,
	viewportHeight: number,
	screenX: number,
	screenY: number,
	target: { x: number; y: number },
): DisplayPointMappingResult {
	if (bounds.width <= 0 || bounds.height <= 0) {
		return DisplayPointMappingResult.Invalid;
	}
	const relativeX = screenX - bounds.left;
	const relativeY = screenY - bounds.top;
	target.x = ((relativeX / bounds.width) * viewportWidth) | 0;
	target.y = ((relativeY / bounds.height) * viewportHeight) | 0;
	return relativeX >= 0
		&& relativeX < bounds.width
		&& relativeY >= 0
		&& relativeY < bounds.height
		? DisplayPointMappingResult.Inside
		: DisplayPointMappingResult.Outside;
}

export interface VideoOutput {
	/** Retained half-open visible bounds in the full presentation target's logical pixels. */
	readonly visibleViewportBounds: Readonly<RectBounds>;
	/**
	 * Presentation target pixels per scanout pixel on each axis while the CRT draws;
	 * without the CRT the target has the scanout size. At two the CRT shapes the inside
	 * of a source pixel: a scanline's beam and gap, a blur towards the nearer neighbour.
	 */
	readonly presentationScale: number;
	/** Publish raster dimensions and the logical composition displayed in them together. */
	setDisplaySize(width: number, height: number, viewportWidth: number, viewportHeight: number): void;
	measureDisplay(): VideoOutputBounds;
}
