import { loadBrowserMedia } from './media';

// The ROMs and the emulator download side by side, so the boot bar moves from the start.
const pendingMedia = loadBrowserMedia(document.body.dataset.systemRom, document.body.dataset.defaultRom);
void import('./run_player').then(player => player.runBrowserPlayer(pendingMedia));
