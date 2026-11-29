export type ProgramCompileDomain = 'cart' | 'system';
export const SYSTEM_STARTUP_MODULE_PATH = 'bmsx/startup';

export const SYSTEM_ROM_VECTOR_HANDLER_NAME_SET: ReadonlySet<string> = new Set([
	'irq',
	'exception',
]);
