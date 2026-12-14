import { parseRomDocument } from '../../../toolchain/ts/rompack/rom_data';
import { aemDocumentFormat } from './document';
import { formatAemYamlDocument } from './yaml_formatter';

export function formatAemDocument(source: string, path: string, lines: readonly string[]): string {
	if (source.length === 0) {
		return '';
	}
	const format = aemDocumentFormat(path);
	if (format === 'yaml') {
		try {
			parseRomDocument(path, source);
			return source;
		} catch {
			const repaired = formatAemYamlDocument(source, lines);
			parseRomDocument(path, repaired);
			return repaired;
		}
	}
	const doc = parseRomDocument(path, source).value;
	const hadTrailingNewline = source.endsWith('\n');
	const formatted = JSON.stringify(doc, null, 2);
	if (hadTrailingNewline) {
		return formatted.endsWith('\n') ? formatted : `${formatted}\n`;
	}
	if (formatted.endsWith('\n')) {
		return formatted.slice(0, formatted.length - 1);
	}
	return formatted;
}
