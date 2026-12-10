/**
 * A browser destination reaches the user from an external executable, so it is admitted by
 * shape, not trusted. Loopback authorization carries a per-attempt PKCE challenge, state and
 * a port the app-server picks (it steps off an occupied one), so only the parts that bound
 * where the grant can travel are pinned: the issuer, and a callback on this host.
 */
export function admitsAuthorizationUrl(raw: string): boolean {
	let url: URL, callback: URL;
	try {
		url = new URL(raw);
		callback = new URL(url.searchParams.get('redirect_uri') ?? '');
	} catch { return false; }
	// The port is the app-server's to choose, so it is deliberately not pinned here.
	return url.origin === 'https://auth.openai.com' && url.pathname === '/oauth/authorize'
		&& callback.protocol === 'http:' && (callback.hostname === 'localhost' || callback.hostname === '127.0.0.1')
		&& callback.pathname === '/auth/callback';
}
