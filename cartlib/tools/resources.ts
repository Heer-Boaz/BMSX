import type { RomAsset } from './assets';

/** The file cartlib's build writes next to a cart's data objects and attaches to its builds. */
export const CART_RESOURCES_FILE = 'resources.bin';

/** `resources.bin`: a cart's assets as tooling reads them. Each names its data symbols the way the
 * converters named them; the linker map of a build places them. */
export type CartResources = { resources: RomAsset[] };
