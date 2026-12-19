import type * as CartlibIdentity from './cartlib_identity';

/** cartlib's release's `cartlib_identity.ts`: its identity is fixed when the release is made. */

declare const CARTLIB_IDENTITY: string;

export const cartlibIdentity: typeof CartlibIdentity.cartlibIdentity = () => CARTLIB_IDENTITY;
