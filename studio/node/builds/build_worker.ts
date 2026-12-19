import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { reportBuildDiagnostics, type BuildReporter } from 'bmsx/scripts/lib/build_reporter';
import { resolveReadPath, type FileAccess } from 'bmsx/scripts/lib/file_access';
import { RomArtifactStore } from 'bmsx/scripts/rompacker/artifacts';
import { prepareCartLink } from 'bmsx/scripts/rompacker/build';
import { convertCartAssets } from 'cartlib/tools/build';
import { CART_RESOURCES_FILE } from 'cartlib/tools/resources';

export type CartBuildOptions = {
	target: string; projectRoot: string; systemRom: string;
	debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess;
};

// Workers cannot publish. Losing their owner ends compilation, not just observation.
const orphaned = () => process.exit(1);
process.once('disconnect', orphaned);
process.once('message', async ({ options, root, stage }: { options: CartBuildOptions; root: string; stage: string }) => {
	try {
		const progress: BuildReporter = event => {
			if (event.type === 'diagnostic') reportBuildDiagnostics(event);
			else process.send!({ type: 'progress', phase: event.message });
		};
		// cartlib's standard build: its converted assets, attaching resources.bin and the project's artwork.
		const linkRoot = await convertCartAssets(options.projectRoot, options.inputAccess, progress);
		const artwork = join(options.projectRoot, 'artwork');
		const result = await prepareCartLink({ ...options, manifest: join(options.projectRoot, 'res', 'manifest', 'manifest.rommanifest'), linkRoot,
			attachments: [join(linkRoot, CART_RESOURCES_FILE), ...(existsSync(resolveReadPath(options.inputAccess, artwork)) ? [artwork] : [])] },
			new RomArtifactStore(root), stage, progress);
		process.send!({ type: 'prepared', result }, () => { process.removeListener('disconnect', orphaned); process.disconnect(); });
	} catch (error) { process.send!({ type: 'failed', error: error instanceof Error ? error.message : String(error) }, () => { process.removeListener('disconnect', orphaned); process.disconnect(); }); }
});
