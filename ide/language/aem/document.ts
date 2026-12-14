export const AEM_SUFFIXES = ['.aem.yaml', '.aem.yml', '.aem.json'];

export function isAemPath(path: string): boolean {
	const lower = path.toLowerCase();
	return AEM_SUFFIXES.some(suffix => lower.endsWith(suffix));
}

export function aemDocumentFormat(path: string): 'yaml' | 'json' {
	return path.toLowerCase().endsWith('.json') ? 'json' : 'yaml';
}
