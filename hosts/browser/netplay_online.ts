import type { HostNetplay } from '../common/netplay/host';
import type { HostMenuFrontendCommand } from '../common/host_overlay_menu';
import { BrowserClipboard } from './clipboard';
import { RtcNetplayLink, type NetplayConfig } from './netplay_rtc_link';

/** Playing with someone over the internet, as the player sees it in the menu. A player invites
 * another by making a room, whose address is this page's from then on. Until someone comes the
 * player plays on alone and can copy the address again or take the invitation back. Together,
 * either can leave. A page opened at a room's address goes into that room. */
export class BrowserOnline {
	private readonly clipboard = new BrowserClipboard();
	private link: RtcNetplayLink | null = null;
	private netplay!: HostNetplay;
	private notify!: (text: string) => void;
	private readonly alone: readonly HostMenuFrontendCommand[] = [{ kind: 'command', label: 'INVITE A PLAYER', run: () => {
		const address = new URL(window.location.href);
		address.searchParams.set('room', Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''));
		window.history.replaceState(null, '', address);
		this.enter(address, true);
		this.copy();
	} }];
	private readonly invited: readonly HostMenuFrontendCommand[] = [
		{ kind: 'command', label: 'COPY INVITATION LINK', run: () => this.copy() },
		{ kind: 'command', label: 'CANCEL INVITATION', run: () => {
			this.link!.close();
			this.end();
		} },
	];
	private readonly together: readonly HostMenuFrontendCommand[] = [{ kind: 'command', label: 'LEAVE ONLINE GAME', run: () => this.netplay.leave() }];

	public constructor(private readonly config: NetplayConfig) {}

	/** The rows of the menu, as things stand. */
	public get commands(): readonly HostMenuFrontendCommand[] {
		return this.link === null ? this.alone : this.netplay.session === null ? this.invited : this.together;
	}

	/** The machine is there: a page opened at a room's address goes into the room. */
	public start(netplay: HostNetplay, notify: (text: string) => void): void {
		this.netplay = netplay;
		this.notify = notify;
		window.addEventListener('pagehide', () => netplay.leave());
		const address = new URL(window.location.href);
		if (!address.searchParams.has('room')) return;
		this.enter(address, false);
		notify('JOINING ONLINE GAME');
	}

	private enter(address: URL, hosting: boolean): void {
		this.link = new RtcNetplayLink(this.netplay, this.config, address.searchParams.get('room')!, hosting, notice => {
			if (this.link === null) return;
			this.end();
			if (notice !== null) this.notify(notice);
		});
	}

	/** The room is over: the page is an ordinary one again. */
	private end(): void {
		this.link = null;
		const address = new URL(window.location.href);
		address.searchParams.delete('room');
		window.history.replaceState(null, '', address);
	}

	private copy(): void {
		// A browser lets the clipboard be written on a key or a touch, not always on a pad's button.
		this.clipboard.writeText(window.location.href).then(
			() => this.notify('INVITATION LINK COPIED'),
			() => this.notify('SHARE THIS PAGE\'S ADDRESS'));
	}
}
