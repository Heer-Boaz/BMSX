import type { StudioProjectAdmission } from './studio_projects';

/** Accepted workspace builds outlive their observers. Request IDs reconcile lost acknowledgements. */
export type StudioBuildRequest = { requestId: string; target: string; debug: boolean; optLevel: 0 | 1 | 2 | 3 };
export type StudioBuildState = 'queued' | 'running' | 'publishing' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
/** Server start time orders sessions; sequence orders observations within one lifetime. */
export type StudioBuildVersion = { generation: number; sequence: number };
export type StudioBuildJob = {
	request: StudioBuildRequest; state: StudioBuildState; phase: string; acceptedAt: number; updatedAt: number;
	version: StudioBuildVersion;
	/** The cached output may have been replaced by a later build. */
	artifactAvailable: boolean;
	artifact?: string; error?: string;
	/** Source context selected for this live request. */
	project: StudioProjectAdmission;
};
export type StudioBuildSnapshot = { generation: number; revision: number; jobs: readonly StudioBuildJob[] };
export type StudioBuildChange = { revision: number; job: StudioBuildJob };
export function compareBuildVersions(left: StudioBuildVersion, right: StudioBuildVersion): number {
	return left.generation - right.generation || left.sequence - right.sequence;
}
export function isBuildTerminal(state: StudioBuildState): boolean {
	return state === 'completed' || state === 'failed' || state === 'cancelled' || state === 'interrupted';
}
