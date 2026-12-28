import { writeByteString } from 'bmsx-common/byte_string';
import { writeLE32 } from 'bmsx-common/endian';
import { requireObject, requireObjectKey } from 'bmsx-common/serializer/binencoder';
import { CART_RAM_SIZE } from 'bmsx-spec/bmsx/memory_map';
import {
	CART_MANIFEST_BUTTONS_OFFSET, CART_MANIFEST_DEVICES_OFFSET, CART_MANIFEST_DEVICE_MAILBOX, CART_MANIFEST_DEVICE_ROM,
	CART_MANIFEST_RAM_BYTE_COUNT_OFFSET, CART_MANIFEST_TITLE_OFFSET,
} from 'bmsx-spec/bmsx/rom_package';
import type { CartManifest } from 'bmsx-spec/rompack/manifest';

/** The names a manifest has for the pad buttons, by their bit in the pad-buttons word. */
const BUTTON_NAMES = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right', 'home', 'touch'];

/** The BIOS shows the title on one line of its boot screen, in its own font. */
const TITLE = /^[ -~]{1,40}$/;

function assertObjectKeys(object: Record<string, unknown>, allowed: readonly string[], label: string): void {
	for (const key of Object.keys(object)) {
		if (!allowed.includes(key)) throw new Error(`${label}.${key} is not part of the cartridge manifest schema.`);
	}
}

function requireArray(object: Record<string, unknown>, key: string, label: string): readonly unknown[] {
	const value = requireObjectKey(object, key, label);
	if (!Array.isArray(value)) throw new Error(`${label}.${key} must be an array.`);
	return value;
}

/** The manifest a cartridge's author writes, as the one its ROM carries. */
export function parseCartManifest(value: unknown, label: string): CartManifest {
	const root = requireObject(value, label);
	assertObjectKeys(root, ['title', 'buttons', 'hardware'], label);
	const title = requireObjectKey(root, 'title', label);
	if (typeof title !== 'string' || !TITLE.test(title)) {
		throw new Error(`${label}.title must be 1 through 40 printable ASCII characters, which the BIOS shows when the cartridge starts.`);
	}
	const manifest: CartManifest = { title, buttons: 0, romPresent: false, ramByteCount: null, mailboxPresent: false };
	for (const name of requireArray(root, 'buttons', label)) {
		const bit = BUTTON_NAMES.indexOf(name as string);
		if (bit === -1) throw new Error(`${label}.buttons names ${JSON.stringify(name)}, which is none of ${BUTTON_NAMES.join(', ')}.`);
		manifest.buttons |= 1 << bit;
	}
	for (const [index, device] of requireArray(root, 'hardware', label).entries()) {
		const deviceLabel = `${label}.hardware[${index}]`;
		const object = requireObject(device, deviceLabel);
		const type = requireObjectKey(object, 'type', deviceLabel);
		assertObjectKeys(object, type === 'ram' ? ['type', 'bytes'] : ['type'], deviceLabel);
		switch (type) {
			case 'rom':
				if (manifest.romPresent) throw new Error(`${label}.hardware contains more than one ROM device.`);
				manifest.romPresent = true;
				break;
			case 'ram': {
				if (manifest.ramByteCount !== null) throw new Error(`${label}.hardware contains more than one RAM device.`);
				const bytes = requireObjectKey(object, 'bytes', deviceLabel) as number;
				if (!Number.isInteger(bytes) || bytes < 1 || bytes > CART_RAM_SIZE) {
					throw new Error(`${deviceLabel}.bytes must be an integer from 1 through ${CART_RAM_SIZE}.`);
				}
				manifest.ramByteCount = bytes;
				break;
			}
			case 'mailbox':
				if (manifest.mailboxPresent) throw new Error(`${label}.hardware contains more than one mailbox device.`);
				manifest.mailboxPresent = true;
				break;
			default:
				throw new Error(`${deviceLabel}.type is not a supported cartridge device.`);
		}
	}
	return manifest;
}

/** The names of the buttons in a manifest's mask. */
export function cartButtonNames(buttons: number): string[] {
	return BUTTON_NAMES.filter((_, bit) => (buttons & (1 << bit)) !== 0);
}

export function encodeCartManifest(manifest: CartManifest): Uint8Array {
	const { title } = manifest;
	const bytes = new Uint8Array(CART_MANIFEST_TITLE_OFFSET + title.length);
	writeLE32(bytes, CART_MANIFEST_BUTTONS_OFFSET, manifest.buttons);
	writeLE32(bytes, CART_MANIFEST_DEVICES_OFFSET, (manifest.romPresent ? CART_MANIFEST_DEVICE_ROM : 0)
		| (manifest.mailboxPresent ? CART_MANIFEST_DEVICE_MAILBOX : 0));
	writeLE32(bytes, CART_MANIFEST_RAM_BYTE_COUNT_OFFSET, manifest.ramByteCount ?? 0);
	writeByteString(bytes, CART_MANIFEST_TITLE_OFFSET, title);
	return bytes;
}
