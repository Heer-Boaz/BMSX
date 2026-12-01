import { CART_READ_QUALIFIER, CART_ROM_BASE } from '../bmsx/memory_map';
import type { ExecutionDomainId } from './execution_domain';

/** Immutable image words are mapped addresses; live metadata identities also name their socket. */
export function bindBlua32MetadataAddress(address: number, domain: ExecutionDomainId): number {
	return address < CART_ROM_BASE ? address : (address | CART_READ_QUALIFIER | (domain === 1 ? 0x80000000 : 0)) >>> 0;
}
