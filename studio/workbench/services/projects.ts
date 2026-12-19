import type { StudioCartridgeProject } from '../../common/studio_projects';

export interface WorkspaceProjects {
	createCartridge(target: string): Promise<StudioCartridgeProject>;
}
