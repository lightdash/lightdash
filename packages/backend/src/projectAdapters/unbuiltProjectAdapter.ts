import type { ProjectAdapter } from '../types';

export class UnbuiltProjectAdapter implements ProjectAdapter {
    readonly dbtProjectDir = undefined;

    constructor(readonly buildError: unknown) {}

    private async rejectWithBuildError(): Promise<never> {
        throw this.buildError;
    }

    prepareDbtSource: ProjectAdapter['prepareDbtSource'] = () =>
        this.rejectWithBuildError();

    compileAllExplores: ProjectAdapter['compileAllExplores'] = () =>
        this.rejectWithBuildError();

    prepareExploreStream: ProjectAdapter['prepareExploreStream'] = () =>
        this.rejectWithBuildError();

    getDbtPackages: ProjectAdapter['getDbtPackages'] = () =>
        this.rejectWithBuildError();

    getDbtManifest: ProjectAdapter['getDbtManifest'] = () =>
        this.rejectWithBuildError();

    test: ProjectAdapter['test'] = () => this.rejectWithBuildError();

    getLightdashProjectConfig: ProjectAdapter['getLightdashProjectConfig'] =
        () => this.rejectWithBuildError();

    getProjectContext: ProjectAdapter['getProjectContext'] = () =>
        this.rejectWithBuildError();

    releaseDisk: ProjectAdapter['releaseDisk'] = async () => {};

    destroy: ProjectAdapter['destroy'] = async () => {};
}
