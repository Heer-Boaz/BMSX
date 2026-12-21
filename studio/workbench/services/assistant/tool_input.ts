/** External model arguments are admitted once at the Studio tool boundary. */
export class StudioToolInputError extends Error {}

/**
 * Names the arguments a call got wrong against the fields a tool declares, so the caller can
 * correct the call it sent. Undefined when the names fit. Value types are the tool's own concern.
 */
export function argumentMismatch(keys: readonly string[], declared: readonly string[], required: readonly string[], closed = true): string | undefined {
	const unknown = closed ? keys.filter(key => !declared.includes(key)) : [];
	const missing = required.filter(field => !keys.includes(field));
	if (unknown.length === 0 && missing.length === 0) return undefined;
	const parts: string[] = [];
	if (unknown.length !== 0) parts.push(`unknown argument${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}`);
	if (missing.length !== 0) parts.push(`missing ${missing.join(', ')}`);
	parts.push(declared.length === 0 ? 'this tool takes no arguments'
		: `expected ${declared.map(field => required.includes(field) ? field : `${field} (optional)`).join(', ')}`);
	const text = parts.join('; ');
	return text[0].toUpperCase() + text.slice(1) + '.';
}

export function toolArguments(input: unknown, fields: readonly string[]): Record<string, unknown> {
	if (!input || typeof input !== 'object' || Array.isArray(input)) throw new StudioToolInputError('Tool arguments must be an object');
	const mismatch = argumentMismatch(Object.keys(input), fields, fields);
	if (mismatch !== undefined) throw new StudioToolInputError(mismatch);
	return input as Record<string, unknown>;
}
