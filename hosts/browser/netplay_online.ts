import type { HostNetplay } from '../common/netplay/host';
import type { HostMenuOnline, HostOverlayMenu } from '../common/host_overlay_menu';
import { BrowserClipboard } from './clipboard';
import { RtcNetplayLink, type NetplayConfig } from './netplay_rtc_link';

/** Where a tab keeps the room its player invited to: loaded again, the page is that room's host again. */
const HOSTED_ROOM = 'bmsx.netplay.hosting';

/** Whether this tab's player is the one who invited to the room. */
export function hostsRoom(room: string): boolean {
	return sessionStorage.getItem(HOSTED_ROOM) === room;
}

/** How long a player has waited, as the page says it. */
function waited(sinceMs: number): string {
	const seconds = Math.floor((performance.now() - sinceMs) / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Playing with someone over the internet, as the player sees it in the menu: one row that says how
 * things stand, and what A does about it. A player invites another by making a room, whose address
 * is this page's from then on and goes to the other by hand. A page opened at a room's address goes
 * into that room: its player waits at that row, not in a game of their own, until the host's machine
 * is there. The row counts how long either has waited, and waiting ends when the player says so.
 *
 * The invitation stands until the player who made it takes it back or leaves: when the guest is
 * gone, the room waits for the next one, who may be the same player on a page loaded again. */
export class BrowserOnline {
	private readonly clipboard = new BrowserClipboard();
	private link: RtcNetplayLink | null = null;
	private netplay!: HostNetplay;
	private menu!: HostOverlayMenu;
	private readonly invite = (): void => {
		const address = new URL(window.location.href);
		address.searchParams.set('room', Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''));
		sessionStorage.setItem(HOSTED_ROOM, address.searchParams.get('room')!);
		this.enter(address, true);
		this.send(address);
	};

	private readonly alone = this.invitation(null);
	/** What a player who waits sees at this moment; null when nobody waits. */
	private waiting: (() => HostMenuOnline) | null = null;
	private clock = 0;
	private isHost = false;

	private shown = this.alone;
	private readonly button = document.getElementById('host-online-control')!;

	/** How things stand. The button of the touch controls says in the same breath whether this player
	 * is alone, waits or plays with another. */
	public get state(): HostMenuOnline { return this.shown; }
	private set state(state: HostMenuOnline) {
		this.shown = state;
		this.button.dataset.online = this.waiting !== null ? 'waiting' : this.link === null ? 'alone' : 'together';
	}

	public constructor(private readonly config: NetplayConfig) {}

	/** The machine is there: a page opened at a room's address goes into the room. */
	public start(netplay: HostNetplay, menu: HostOverlayMenu): void {
		this.netplay = netplay;
		this.menu = menu;
		netplay.onTogether = (): void => this.together();
		netplay.onFailed = (error): void => {
			console.error(error);
			this.leave();
			this.menu.showNotice('ONLINE PLAY FAILED');
			this.state = this.invitation('ONLINE PLAY FAILED');
		};
		// A page that goes tells the other player, and keeps its room for when it is loaded again.
		window.addEventListener('pagehide', () => {
			this.netplay.leave();
			this.link?.close();
		});
		const address = new URL(window.location.href), room = address.searchParams.get('room');
		if (room === null) return;
		this.enter(address, hostsRoom(room));
		menu.openOnline();
	}

	/** What a player who is alone can do, and what came of the last time. */
	private invitation(line: string | null): HostMenuOnline {
		return { icon: 'menu_invite', label: 'INVITE A FRIEND', line, run: this.invite };
	}

	private enter(address: URL, hosting: boolean): void {
		window.history.replaceState(null, '', address);
		const since = performance.now(), run = (): void => this.leave();
		this.waiting = (): HostMenuOnline => hosting
			? { icon: 'menu_cancel', label: 'CANCEL INVITATION', line: `SEND THE LINK  ${waited(since)}`, run }
			: { icon: 'menu_cancel', label: 'STOP LOOKING', line: `LOOKING FOR THE HOST  ${waited(since)}`, run };
		this.state = this.waiting();
		window.clearInterval(this.clock);
		this.clock = window.setInterval(() => { this.state = this.waiting!(); }, 1000);
		this.isHost = hosting;
		this.link = new RtcNetplayLink(this.netplay, this.config, address.searchParams.get('room')!, hosting, notice => {
			// The host's guest is gone: the room waits for the next one.
			if (hosting && notice === null) {
				this.enter(address, true);
				return;
			}
			this.end();
			if (notice !== null) this.menu.showNotice(notice);
			// A guest can ask again: the host may have been away for a moment.
			this.state = hosting ? this.invitation(notice)
				: { icon: 'menu_reboot', label: 'TRY AGAIN', line: notice ?? 'THE HOST LEFT', run: () => this.enter(address, false) };
		});
	}

	/** The players share a machine. A machine shared again, after a load, changes nothing for who waits no more. */
	private together(): void {
		if (this.waiting === null) return;
		this.wait();
		// The guest's players are the machine's from the first pad that is not the host's.
		const mine = this.netplay.session!.mine, guests = this.isHost ? ~mine : mine;
		const player = 32 - Math.clz32(guests & -guests);
		const line = this.isHost ? `PLAYER ${player} PLAYS WITH YOU` : `YOU ARE PLAYER ${player}`;
		this.state = { icon: 'menu_cancel', label: 'END ONLINE GAME', line, run: () => this.leave() };
		if (this.isHost) {
			this.menu.showNotice(`PLAYER ${player} JOINED`);
			return;
		}
		this.menu.dismiss();
		this.menu.showNotice(line);
	}

	/** Nobody waits any more. */
	private wait(): void {
		this.waiting = null;
		window.clearInterval(this.clock);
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
		this.state = this.alone;
		sessionStorage.removeItem(HOSTED_ROOM);
		const address = new URL(window.location.href);
		address.searchParams.delete('room');
		window.history.replaceState(null, '', address);
	}

	/** A phone sends the address to another app; elsewhere the clipboard takes it. */
	private send(address: URL): void {
		if (matchMedia('(pointer: coarse)').matches && navigator.share !== undefined) {
			navigator.share({ url: address.href }).catch((error: DOMException) => {
				// A player who closes the share sheet has said no; anything else is told.
				if (error.name !== 'AbortError') this.menu.showNotice('SHARING FAILED');
			});
			return;
		}
		// A browser lets the clipboard be written on a key or a touch, not always on a pad's button.
		this.clipboard.writeText(address.href).then(
			() => this.menu.showNotice('INVITATION LINK COPIED'),
			() => this.menu.showNotice('SHARE THIS PAGE\'S ADDRESS'));
	}
}
