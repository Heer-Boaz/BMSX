import { readFileSync } from 'node:fs';
import { collectCartSourceFiles } from '../rompacker/cart_source_files';
import { lintCartSources } from './cart_lua_linter';

const [profile, ...roots] = process.argv.slice(2);
if ((profile !== 'cart' && profile !== 'general') || !roots.length) {
	throw new Error('Usage: npm run lint:lua -- cart|general <source folders...>');
}
const sources = collectCartSourceFiles(roots, 'workspace').map(path => ({ path, text: readFileSync(path, 'utf8') }));
void lintCartSources({ profile, sources });
