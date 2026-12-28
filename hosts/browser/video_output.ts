import type { VideoOutput, VideoOutputBounds } from 'bmsx-machine/render/video_output';
import { create_rect_bounds, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { GX_GPU_DISPLAY_ASPECT_HEIGHT, GX_GPU_DISPLAY_ASPECT_WIDTH } from 'bmsx-spec/bmsx/model';
import type { BrowserOnscreenGamepadView } from './onscreen_gamepad_view';
import { CONTROL_GAP, WIDE_PORTRAIT_WIDTH } from './onscreen_gamepad_layout';
import { WorkspaceDisplay } from '../common/workspace_display';
import type { PointerCursor } from '../common/input/pointer_event';
import { DisplayGeometry } from '../common/display_geometry';

export type BrowserScreenFit = 'fit' | 'overscan';
// An explicit presentation policy, not a claim that carts author safe borders.
const OVERSCAN_VISIBLE_FRACTION = 0.9;

/** Visible player bounds, canvas fitting and independent control-overlay layout. */
export class BrowserVideoOutput implements VideoOutput {
	public readonly workspace = new WorkspaceDisplay(0, 0, window.devicePixelRatio, () => { this.fittingPending = true; });
	public readonly geometry = new DisplayGeometry();
	private pointerCursor: PointerCursor = 'default';
	public readonly visibleViewportBounds: RectBounds;
	public presentationScale(crt: boolean): number { return crt ? 2 : 1; }
	private readonly playerSurface: HTMLElement;
	private readonly controllerViewport: HTMLElement | null;
	private readonly visualViewport: VisualViewport | null;
	private readonly resizeObserver: ResizeObserver;
	private resolutionQuery: MediaQueryList;
	private layoutPending = true;
	private fittingPending = true;
	private readonly availableBounds = create_rect_bounds();
	private portrait = false;
	private phone = false;
	private selectedScreenFit: BrowserScreenFit;

	public constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly controlView: BrowserOnscreenGamepadView | null,
		screenFit: BrowserScreenFit,
	) {
		this.selectedScreenFit = screenFit;
		this.geometry.update(0, 0, 0, 0, canvas.width, canvas.height, canvas.width, canvas.height);
		this.visibleViewportBounds = { left: 0, top: 0, right: canvas.width, bottom: canvas.height };
		this.playerSurface = canvas.ownerDocument.getElementById('player-surface');
		// In the installed touch player both the canvas and controls are fixed
		// to the same CSS surface. There is no retracting tab chrome to track.
		const installed = controlView && window.matchMedia('(display-mode: standalone)').matches;
		this.controllerViewport = controlView && !installed ? canvas.ownerDocument.getElementById('controller-viewport') : null;
		this.visualViewport = installed ? null : window.visualViewport;
		// Re-arm a resolution query on DPR changes, as VS Code's pixel-ratio
		// owner does; logical player bounds need not change with the monitor.
		this.resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
		this.resolutionQuery.addEventListener('change', this.onResolutionChange);
		this.resizeObserver = new ResizeObserver(this.invalidateLayout);
		this.resizeObserver.observe(this.playerSurface);
		if (this.controllerViewport) this.resizeObserver.observe(this.controllerViewport);
		window.addEventListener('resize', this.invalidateLayout);
		window.addEventListener('scroll', this.invalidateLayout, true);
		window.addEventListener('orientationchange', this.invalidateLayout);
		if (this.visualViewport) {
			this.visualViewport.addEventListener('resize', this.invalidateLayout);
			this.visualViewport.addEventListener('scroll', this.invalidateLayout);
		}
	}

	public setDisplaySize(width: number, height: number, viewportWidth: number, viewportHeight: number): void {
		// Until the frame's final display fitting, the existing clip keeps its
		// source fractions. Publish it in the new target coordinates now.
		const widthScale = viewportWidth / this.geometry.viewportWidth;
		const heightScale = viewportHeight / this.geometry.viewportHeight;
		this.visibleViewportBounds.left *= widthScale;
		this.visibleViewportBounds.right *= widthScale;
		this.visibleViewportBounds.top *= heightScale;
		this.visibleViewportBounds.bottom *= heightScale;
		if (width !== this.geometry.targetWidth || height !== this.geometry.targetHeight) this.fittingPending = true;
		const bounds = this.geometry.bounds;
		this.geometry.update(bounds.left, bounds.top, bounds.width, bounds.height, width, height, viewportWidth, viewportHeight);
	}

	public measureDisplay(): Readonly<VideoOutputBounds> {
		return this.geometry.bounds;
	}

	public setPointerCursor(cursor: PointerCursor): void {
		if (cursor === this.pointerCursor) return;
		this.pointerCursor = cursor;
		this.canvas.style.cursor = cursor;
	}

	public get screenFit(): BrowserScreenFit { return this.selectedScreenFit; }

	public setScreenFit(mode: BrowserScreenFit): void {
		if (mode === this.selectedScreenFit) return;
		this.selectedScreenFit = mode;
		this.fitDisplay();
	}

	/** Host-area changes may resize the render target, so consume them before drawing. */
	public prepareFrame(): void {
		if (this.layoutPending) this.refreshLayout();
		else if (this.fittingPending) this.fitDisplay();
	}

	/** A frame may change scanout/target size. Fit that completed image without
	 * reallocating it after drawing or advancing another frame. */
	public finishFrame(): void {
		if (this.fittingPending) this.fitDisplay();
	}

	/** Initial geometry is published synchronously before the input source activates. */
	public refreshLayout(): void {
		this.layoutPending = false;
		const surface = this.playerSurface;
		const viewport = this.visualViewport;
		const style = window.getComputedStyle(surface);
		const insetLeft = Number.parseFloat(style.paddingLeft);
		const insetTop = Number.parseFloat(style.paddingTop);
		const insetRight = Number.parseFloat(style.paddingRight);
		const insetBottom = Number.parseFloat(style.paddingBottom);
		// A tab has separate, stable interaction bounds and a dynamic visible
		// viewport. In standalone mode both use the same fixed CSS coordinates:
		// client rects and visual offsets can move apart by a status bar each.
		let left: number, top: number, right: number, bottom: number;
		let controlLeft: number, controlTop: number, fullWidth: number, fullHeight: number;
		if (viewport) {
			const player = surface.getBoundingClientRect();
			left = Math.max(player.left, viewport.offsetLeft + insetLeft);
			top = Math.max(player.top, viewport.offsetTop + insetTop);
			right = Math.min(player.right, viewport.offsetLeft + viewport.width - insetRight);
			bottom = Math.min(player.bottom, viewport.offsetTop + viewport.height - insetBottom);
			if (this.controllerViewport) {
				const controls = this.controllerViewport.getBoundingClientRect();
				controlLeft = controls.left + insetLeft;
				controlTop = controls.top + insetTop;
				fullWidth = controls.width;
				fullHeight = controls.height;
			}
		} else {
			fullWidth = surface.clientWidth;
			fullHeight = surface.clientHeight;
			controlLeft = left = surface.offsetLeft + insetLeft;
			controlTop = top = surface.offsetTop + insetTop;
			right = left + fullWidth - insetLeft - insetRight;
			bottom = top + fullHeight - insetTop - insetBottom;
		}
		if (this.controlView) {
			const controlWidth = Math.max(0, fullWidth - insetLeft - insetRight);
			const controlHeight = Math.max(0, fullHeight - insetTop - insetBottom);
			this.phone = Math.min(fullWidth, fullHeight) < WIDE_PORTRAIT_WIDTH;
			const deckHeight = this.controlView.measurePortraitDeckHeight(controlWidth, controlHeight);
			const portrait = deckHeight !== 0;
			// A width-derived video slot keeps control placement independent of
			// scanout resolution, DPR, overscan and visual-only viewport changes.
			// Portrait has vertical room: reserve the tallest permitted width
			// even in Fit, instead of needlessly cropping top/bottom game text.
			const slotHeight = Math.min(controlWidth * GX_GPU_DISPLAY_ASPECT_HEIGHT
				/ (GX_GPU_DISPLAY_ASPECT_WIDTH * OVERSCAN_VISIBLE_FRACTION),
				controlHeight - deckHeight - CONTROL_GAP);
			this.controlView.layout(controlLeft, controlTop,
				controlWidth, controlHeight, portrait ? controlTop + slotHeight + CONTROL_GAP : undefined);
		}
		// The authored portrait deck owns its boundary; canvas fitting consumes it.
		// Landscape controls remain overlays on the full dynamic visible space.
		const portraitDeckTop = this.controlView ? this.controlView.portraitDeckTop : null;
		const width = Math.max(0, right - left);
		const height = Math.max(0, (portraitDeckTop === null ? bottom : Math.min(bottom, portraitDeckTop)) - top);
		write_rect_bounds(this.availableBounds, left, top, left + width, top + height);
		this.portrait = portraitDeckTop !== null;
		this.workspace.layout(width, height, window.devicePixelRatio);
		this.fitDisplay();
	}

	private fitDisplay(): void {
		this.fittingPending = false;
		const { left, top, right, bottom } = this.availableBounds;
		const width = right - left, height = bottom - top;
		const workspace = this.workspace.active;
		// The workspace maps raster pixels to device pixels; the game frame fits
		// its scanout size, whatever raster the presentation target holds.
		const geometry = this.geometry;
		const renderWidth = workspace ? geometry.targetWidth : geometry.viewportWidth;
		const renderHeight = workspace ? geometry.targetHeight : geometry.viewportHeight;
		const presentationHeight = workspace ? renderHeight : renderWidth * GX_GPU_DISPLAY_ASPECT_HEIGHT / GX_GPU_DISPLAY_ASPECT_WIDTH;
		const overscan = !workspace && this.selectedScreenFit === 'overscan';
		const visibleFraction = overscan ? OVERSCAN_VISIBLE_FRACTION : 1;
		const dpr = window.devicePixelRatio;
		let scale: number;
		if (workspace) {
			scale = 1 / this.workspace.devicePixelRatio;
		} else {
			scale = Math.min(width / renderWidth, height / presentationHeight) / visibleFraction;
			// A single CSS pixel lost on rotation can otherwise cost a phone
			// half a framebuffer of physical pixels.
			if (!this.phone) scale = Math.trunc(scale * dpr * 2) / (dpr * 2);
		}
		const displayWidth = renderWidth * scale;
		const displayHeight = presentationHeight * scale;
		const displayLeft = left + (width - displayWidth) / 2;
		const displayTop = !this.portrait ? top + (height - displayHeight) / 2
			: top + (overscan ? Math.min(0, (height - displayHeight) / 2) : 0);
		this.canvas.style.width = `${displayWidth}px`;
		this.canvas.style.height = `${displayHeight}px`;
		this.canvas.style.left = `${displayLeft}px`;
		this.canvas.style.top = `${displayTop}px`;
		// Clip the actual safe video frame, including the portrait deck edge.
		// CSS clipping also excludes hidden pixels from native hit testing;
		// measureDisplay retains the complete image transform for coordinates.
		const clipTop = Math.max(0, top - displayTop);
		const clipRight = Math.max(0, displayLeft + displayWidth - right);
		const clipBottom = Math.max(0, displayTop + displayHeight - top - height);
		const clipLeft = Math.max(0, left - displayLeft);
		this.canvas.style.clipPath = overscan
			? `inset(${clipTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px)`
			: 'none';
		const viewportWidth = this.geometry.viewportWidth, viewportHeight = this.geometry.viewportHeight;
		write_rect_bounds(this.visibleViewportBounds,
			clipLeft / displayWidth * viewportWidth,
			clipTop / displayHeight * viewportHeight,
			(displayWidth - clipRight) / displayWidth * viewportWidth,
			(displayHeight - clipBottom) / displayHeight * viewportHeight);
		// Publish browser-arranged geometry, not the unquantized CSS request. Input
		// and native text positioning never measure the DOM independently.
		const bounds = this.canvas.getBoundingClientRect();
		this.geometry.update(bounds.left, bounds.top, bounds.width, bounds.height, renderWidth, renderHeight, viewportWidth, viewportHeight);
	}

	public dispose(): void {
		this.resizeObserver.disconnect();
		this.resolutionQuery.removeEventListener('change', this.onResolutionChange);
		window.removeEventListener('resize', this.invalidateLayout);
		window.removeEventListener('scroll', this.invalidateLayout, true);
		window.removeEventListener('orientationchange', this.invalidateLayout);
		if (this.visualViewport) {
			this.visualViewport.removeEventListener('resize', this.invalidateLayout);
			this.visualViewport.removeEventListener('scroll', this.invalidateLayout);
		}
		this.controlView?.dispose();
		this.geometry.dispose();
	}

	private readonly invalidateLayout = (): void => { this.layoutPending = true; };

	private readonly onResolutionChange = (): void => {
		this.resolutionQuery.removeEventListener('change', this.onResolutionChange);
		this.resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
		this.resolutionQuery.addEventListener('change', this.onResolutionChange);
		this.invalidateLayout();
	};
}
