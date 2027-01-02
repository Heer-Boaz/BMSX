import type { HostNetplay } from '../common/netplay/host';
import type { HostMenuFrontendCommand, HostMenuNote, HostOverlayMenu } from '../common/host_overlay_menu';
import { BrowserClipboard } from './clipboard';
import { RtcNetplayLink, type NetplayConfig } from './netplay_rtc_link';

type Rows = readonly (HostMenuNote | HostMenuFrontendCommand)[];

/** As much of an address as the menu shows on a line. */
const LINK_COLUMNS = 28;

/** How long a player has waited, as the page says it. */
function waited(sinceMs: number): string {
	const seconds = Math.floor((performance.now() - sinceMs) / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Playing with someone over the internet, as the player sees it on the menu's ONLINE page: how
 * things stand, and what the player can do about it. A player invites another by making a room,
 * whose address is this page's from then on, and sees on that page who has come. A page opened at
 * a room's address goes into that room: its player waits on the ONLINE page, not in a game of
 * their own, until the host's machine is there. The page counts how long either has waited, and
 * waiting ends when the player says so.
 *
 * The invitation stands until the player who made it takes it back or leaves: when the guest is
 * gone, the room waits for the next one, who may be the same player on a page loaded again. */
export class BrowserOnline {
	private readonly clipboard = new BrowserClipboard();
	private link: RtcNetplayLink | null = null;
	private netplay!: HostNetplay;
	private menu!: HostOverlayMenu;
	private readonly invite: HostMenuFrontendCommand = { kind: 'command', label: 'INVITE A PLAYER', run: () => {
		const address = new URL(window.location.href);
		address.searchParams.set('room', Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''));
		this.enter(address, true);
		this.copy();
	} };
	private readonly leaving: HostMenuFrontendCommand = { kind: 'command', label: 'LEAVE ONLINE GAME', run: () => this.leave() };
	private readonly alone: Rows = [this.invite];
	private readonly cancel: HostMenuFrontendCommand = { kind: 'command', label: 'CANCEL', run: () => this.leave() };
	/** The rows of a player who waits, at this moment; null when nobody waits. */
	private waiting: (() => Rows) | null = null;
	private clock = 0;
	private readonly hosting: Rows = [{ kind: 'note', label: 'PLAYER 2 PLAYS WITH YOU' }, this.leaving];
	private readonly guest: Rows = [{ kind: 'note', label: 'YOU ARE PLAYER 2' }, this.leaving];

	/** The rows of the ONLINE page, as things stand: another list whenever they change. */
	public rows: Rows = this.alone;

	public constructor(private readonly config: NetplayConfig) {}

	/** The machine is there: a page opened at a room's address goes into the room. */
	public start(netplay: HostNetplay, menu: HostOverlayMenu): void {
		this.netplay = netplay;
		this.menu = menu;
		window.addEventListener('pagehide', () => this.leave());
		const address = new URL(window.location.href);
		if (!address.searchParams.has('room')) return;
		this.enter(address, false);
		menu.openOnline();
	}

	private enter(address: URL, hosting: boolean): void {
		window.history.replaceState(null, '', address);
		const since = performance.now(), invitation = hosting ? this.invitation(address) : null;
		this.waiting = invitation === null
			? () => [{ kind: 'note', label: `LOOKING FOR THE HOST  ${waited(since)}` }, this.cancel]
			: () => [{ kind: 'note', label: `WAITING FOR A PLAYER  ${waited(since)}` }, ...invitation];
		this.rows = this.waiting();
		window.clearInterval(this.clock);
		this.clock = window.setInterval(() => { this.rows = this.waiting!(); }, 1000);
		this.link = new RtcNetplayLink(this.netplay, this.config, address.searchParams.get('room')!, hosting, () => {
			// A host who shares the machine again, after a load, has the same guest.
			if (this.waiting === null) return;
			this.wait();
			this.rows = hosting ? this.hosting : this.guest;
			if (hosting) {
				this.menu.showNotice('PLAYER 2 JOINED');
				return;
			}
			this.menu.dismiss();
			this.menu.showNotice('YOU ARE PLAYER 2');
		}, notice => {
			// The host's guest is gone: the room waits for the next one.
			if (hosting && notice === null) {
				this.enter(address, true);
				return;
			}
			this.end();
			this.menu.showNotice(notice ?? 'PLAYER LEFT');
			// A guest can ask again: the host may have been away for a moment.
			this.rows = hosting ? [{ kind: 'note', label: notice! }, this.invite] : [
				{ kind: 'note', label: notice ?? 'THE HOST LEFT' },
				{ kind: 'command', label: 'TRY AGAIN', run: () => this.enter(address, false) },
				this.invite,
			];
		});
	}

	/** Nobody waits any more. */
	private wait(): void {
		this.waiting = null;
		window.clearInterval(this.clock);
	}

	/** What a host sees while nobody has come: the address to send, and how to send it. */
	private invitation(address: URL): Rows {
		const rows: (HostMenuNote | HostMenuFrontendCommand)[] = [];
		const text = address.host + address.pathname + address.search;
		for (let start = 0; start < text.length; start += LINK_COLUMNS) rows.push({ kind: 'note', label: text.slice(start, start + LINK_COLUMNS) });
		// A phone sends an address to another app; elsewhere the clipboard takes it.
		if (navigator.share !== undefined) rows.push({ kind: 'command', label: 'SHARE INVITATION LINK', run: () => void navigator.share({ url: address.href }).catch(() => {}) });
		rows.push(
			{ kind: 'command', label: 'COPY INVITATION LINK', run: () => this.copy() },
			{ kind: 'command', label: 'CANCEL INVITATION', run: () => this.leave() },
		);
		return rows;
	}

	/** This player plays on alone, and the room is over for them. */
	private leave(): void {
		if (this.link === null) return;
		this.netplay.leave();
		this.link.close();
		this.end();
	}

	/** The room is over: the page is an ordinary one again. */
	private end(): void {
		this.link = null;
		this.wait();
		this.rows = this.alone;
		const address = new URL(window.location.href);
		address.searchParams.delete('room');
		window.history.replaceState(null, '', address);
	}

	private copy(): void {
		// A browser lets the clipboard be written on a key or a touch, not always on a pad's button.
		this.clipboard.writeText(window.location.href).then(
			() => this.menu.showNotice('INVITATION LINK COPIED'),
			() => this.menu.showNotice('SHARE THIS PAGE\'S ADDRESS'));
	}
}
