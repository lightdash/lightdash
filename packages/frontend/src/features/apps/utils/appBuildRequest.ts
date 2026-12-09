import {
    type AppChartReference,
    type AppVizBuildContext,
    type AppClarification,
    type AppDashboardReference,
    type AppExternalConnectionReference,
    type DataAppTemplate,
} from '@lightdash/common';
import { type ClarifyParams } from '../hooks/useClarificationRound';
import { type DataAppModelSelection } from '../hooks/useDataAppModelSelection';
import { type GenerateAppParams } from '../hooks/useGenerateApp';

/** Everything the generate call needs, snapshotted at submit time so a
 *  mid-round model or theme switch cannot change what the build runs against. */
export type AppBuildRequest = {
    prompt: string;
    vizContext?: AppVizBuildContext;
    template: DataAppTemplate | undefined;
    fileIds: string[] | undefined;
    appUuid: string;
    charts: AppChartReference[] | undefined;
    dashboard: AppDashboardReference | undefined;
    externalConnections: AppExternalConnectionReference[] | undefined;
    spaceUuid: string | undefined;
    modelRequest: DataAppModelSelection['modelRequest'];
    /** `undefined` leaves the theme to the backend, which applies the
     *  organization default; `null` asks for no theme. */
    designUuid: string | null | undefined;
};

/** The theme a first build asks for. Only a choice the author could see is
 *  sent: their own pick, or the default from a theme list that loaded. With
 *  no list (still loading, or a role that cannot view themes) the field is
 *  left out so the backend applies the organization default. */
export const resolveNewAppDesignUuid = ({
    pickedThemeUuid,
    hasLoadedThemes,
    orgDefaultThemeUuid,
}: {
    pickedThemeUuid: string | null | undefined;
    hasLoadedThemes: boolean;
    orgDefaultThemeUuid: string | null;
}): string | null | undefined => {
    if (pickedThemeUuid !== undefined) return pickedThemeUuid;
    return hasLoadedThemes ? orgDefaultThemeUuid : undefined;
};

export const toAppClarifyParams = (
    request: AppBuildRequest,
): ClarifyParams => ({
    prompt: request.prompt,
    template: request.template,
    charts: request.charts,
    dashboard: request.dashboard,
    fileIds: request.fileIds,
});

export const toAppGeneratePayload = (
    projectUuid: string,
    request: AppBuildRequest,
    clarifications: AppClarification[],
): GenerateAppParams => ({
    projectUuid,
    prompt: request.prompt,
    ...(request.vizContext ? { vizContext: request.vizContext } : {}),
    template: request.template,
    creationExperience: 'app_builder',
    fileIds: request.fileIds,
    appUuid: request.appUuid,
    charts: request.charts,
    dashboard: request.dashboard,
    externalConnections: request.externalConnections,
    // An empty round is the same as no round at all to the backend.
    clarifications: clarifications.length > 0 ? clarifications : undefined,
    spaceUuid: request.spaceUuid,
    ...request.modelRequest,
    designUuid: request.designUuid,
});
