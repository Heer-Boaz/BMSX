import type * as ConverterIdentity from './converter_identity';

/** cartlib's release's `converter_identity.ts`: the identity of the converter it ships, fixed when the release is made. */

declare const CONVERTER_IDENTITY: string;

export const converterIdentity: typeof ConverterIdentity.converterIdentity = () => CONVERTER_IDENTITY;
