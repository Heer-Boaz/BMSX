import type { RectBounds } from 'bmsx-common/rect';
import { create_rect_bounds } from 'bmsx-common/rect';
import type { MenuId } from './top_bar/menu';

type EditorChromeState = {
	topBarBounds: RectBounds;
	menuButtonBounds: RectBounds;
	menuBarHeight: number;
	menuEntryBounds: Record<MenuId, RectBounds>;
};

export const editorChromeState: EditorChromeState = {
	topBarBounds: create_rect_bounds(),
	menuButtonBounds: create_rect_bounds(),
	menuBarHeight: 0,
	menuEntryBounds: {
		file: create_rect_bounds(),
		edit: create_rect_bounds(),
		run: create_rect_bounds(),
		view: create_rect_bounds(),
		tools: create_rect_bounds(),
		window: create_rect_bounds(),
	},
};
