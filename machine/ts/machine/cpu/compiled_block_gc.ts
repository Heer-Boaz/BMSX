import { ValueTag } from '../../spec/blua32/value';
import { valueTagHasGcEdge } from './value';

/** Value definitions can remove the collector edge test before emission. */
export function emitGcEdgeWrite(tag: string, knownTag: ValueTag | undefined, body: string): string {
	if (knownTag !== undefined) return valueTagHasGcEdge(knownTag) ? body : '';
	return `if(${tag}>=${ValueTag.String}&&${tag}<=${ValueTag.Buffer}&&${tag}!==${ValueTag.BuiltinFunction}){${body}}`;
}
