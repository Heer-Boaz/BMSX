import { prepareCartBuild, type CartBuildOptions } from './build';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { reportBuildDiagnostics } from '../../scripts/lib/build_reporter';

// Workers cannot publish. Losing their owner ends compilation, not just observation.
const orphaned = () => process.exit(1);
process.once('disconnect', orphaned);
process.once('message', async ({ options, root, stage }: { options: CartBuildOptions; root: string; stage: string }) => {
	try {
		const result = await prepareCartBuild(options, new RomArtifactStore(root), stage,
			event => {
				if (event.type === 'diagnostic') reportBuildDiagnostics(event);
				else process.send!({ type: 'progress', phase: event.message });
			});
		process.send!({ type: 'prepared', result }, () => { process.removeListener('disconnect', orphaned); process.disconnect(); });
	} catch (error) { process.send!({ type: 'failed', error: error instanceof Error ? error.message : String(error) }, () => { process.removeListener('disconnect', orphaned); process.disconnect(); }); }
});
