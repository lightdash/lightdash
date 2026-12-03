import { isEqual, pickBy } from 'es-toolkit/compat';
import { useEffect, useMemo, useRef, type FC } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { LightdashEventType } from '../../ee/features/embed/events/types';
import useEmbed from '../../ee/providers/Embed/useEmbed';
import {
    dashboardParametersActions,
    selectAreParameterControlsSaved,
    selectDashboardEffectiveParameterValues,
    selectDashboardParameterDefinitions,
    selectDashboardParameterReferences,
    selectEmbedDashboard,
    selectParameterControlPicks,
    selectParameterControls,
    selectParameterPicks,
    selectParameterTilePicks,
    selectParameterValues,
    selectSavedParameters,
    useDashboardDispatch,
    useDashboardSelector,
} from '../../features/dashboard/store';
import { useParameters } from '../../features/parameters';
import { useParameterDataDefaults } from '../../features/parameters/hooks/useParameterDataDefaults';
import {
    getDashboardParameterOverrides,
    getParameterControlPickOverrides,
    getParameterControlPickParams,
    getPickedParameterOverrides,
    isParameterControlPickParam,
} from './dashboardParametersUrl';

type Props = {
    projectUuid: string | undefined;
    isEditMode: boolean;
};

/**
 * Keeps runtime parameter overrides in the URL and loads definitions for the
 * parameters the tiles reference. Renders nothing.
 */
const DashboardParametersSync: FC<Props> = ({ projectUuid, isEditMode }) => {
    const { search, pathname } = useLocation();
    const navigate = useNavigate();
    const embed = useEmbed();
    const dispatch = useDashboardDispatch();

    const parameterValues = useDashboardSelector(selectParameterValues);
    const savedParameters = useDashboardSelector(selectSavedParameters);
    const parameterControls = useDashboardSelector(selectParameterControls);
    const parameterPicks = useDashboardSelector(selectParameterPicks);
    const areParameterControlsSaved = useDashboardSelector(
        selectAreParameterControlsSaved,
    );
    const parameterControlPicks = useDashboardSelector(
        selectParameterControlPicks,
    );
    const dashboardParameterReferences = useDashboardSelector(
        selectDashboardParameterReferences,
    );

    const tokenParameterValues = useDashboardSelector(
        (state) => selectEmbedDashboard(state)?.parameterInteractivity?.values,
    );

    // Keep runtime parameter overrides in shared dashboard URLs. Saved defaults
    // are omitted so unchanged dashboards keep clean, stable URLs.
    useEffect(() => {
        if (embed.mode === 'sdk' || isEditMode) return;
        // What a reload gives the controls by name: the token's values, then the picks the URL keeps
        const namedValues = {
            ...tokenParameterValues,
            ...getPickedParameterOverrides(parameterPicks),
        };

        const currentParams = new URLSearchParams(search);
        const newParams = new URLSearchParams(search);
        const overrides =
            parameterControls === null
                ? getDashboardParameterOverrides(
                      parameterValues,
                      savedParameters,
                  )
                : {
                      ...getPickedParameterOverrides(parameterPicks),
                      // A control's pick beats a value by name
                      ...(areParameterControlsSaved
                          ? {}
                          : getParameterControlPickOverrides(
                                parameterControls,
                                parameterControlPicks,
                                namedValues,
                            )),
                  };

        if (Object.keys(overrides).length === 0) {
            newParams.delete('parameters');
        } else {
            newParams.set('parameters', JSON.stringify(overrides));
        }

        // A saved control's pick goes under its own key, as a named zoom's does.
        // Without controls the keys are left alone.
        if (parameterControls !== null) {
            const pickParams = areParameterControlsSaved
                ? getParameterControlPickParams(
                      parameterControls,
                      parameterControlPicks,
                      namedValues,
                  )
                : {};
            [...newParams.keys()].forEach((key) => {
                if (
                    isParameterControlPickParam(key) &&
                    !Object.hasOwn(pickParams, key)
                ) {
                    newParams.delete(key);
                }
            });
            Object.entries(pickParams).forEach(([key, value]) =>
                newParams.set(key, value),
            );
        }

        if (newParams.toString() !== currentParams.toString()) {
            void navigate(
                { pathname, search: newParams.toString() },
                { replace: true },
            );
        }
    }, [
        areParameterControlsSaved,
        embed.mode,
        isEditMode,
        navigate,
        parameterControlPicks,
        parameterControls,
        parameterPicks,
        parameterValues,
        pathname,
        savedParameters,
        search,
        tokenParameterValues,
    ]);

    // Tell an embedding host when the viewer changes a parameter: when what
    // they chose changes, not while loading fills the values in. The token's
    // own values count as chosen by the host, not the viewer.
    const { dispatchEmbedEvent } = embed;
    const effectiveParameterValues = useDashboardSelector(
        selectDashboardEffectiveParameterValues,
    );
    const parameterTilePicks = useDashboardSelector(selectParameterTilePicks);
    const viewerChoices = useMemo(
        () =>
            JSON.stringify([
                parameterControls === null
                    ? getDashboardParameterOverrides(
                          parameterValues,
                          savedParameters,
                      )
                    : Object.fromEntries(
                          Object.entries(
                              getPickedParameterOverrides(parameterPicks),
                          ).filter(
                              ([key, value]) =>
                                  !isEqual(tokenParameterValues?.[key], value),
                          ),
                      ),
                parameterControlPicks,
                parameterTilePicks,
            ]),
        [
            parameterControls,
            parameterValues,
            savedParameters,
            parameterPicks,
            tokenParameterValues,
            parameterControlPicks,
            parameterTilePicks,
        ],
    );
    const previousViewerChoicesRef = useRef<string | null>(null);
    useEffect(() => {
        if (isEditMode) {
            previousViewerChoicesRef.current = null;
            return;
        }
        const previous = previousViewerChoicesRef.current;
        previousViewerChoicesRef.current = viewerChoices;
        if (previous !== null && previous !== viewerChoices) {
            dispatchEmbedEvent(LightdashEventType.ParameterChanged, {
                parameters: effectiveParameterValues,
            });
        }
        // Only a change in the viewer's choices sends the event
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viewerChoices, isEditMode]);

    const referencedParameterNames = useMemo(
        () => Array.from(dashboardParameterReferences),
        [dashboardParameterReferences],
    );
    const { data: projectParameters } = useParameters(
        projectUuid,
        referencedParameterNames,
        { enabled: !!projectUuid },
    );

    useEffect(() => {
        if (projectParameters) {
            dispatch(
                dashboardParametersActions.addParameterDefinitions(
                    projectParameters,
                ),
            );
        }
    }, [projectParameters, dispatch]);

    // Asked up front: a tile reports what it references only after its first run
    const { data: allProjectParameters, isInitialLoading } = useParameters(
        projectUuid,
        undefined,
    );
    const projectDataDefaultDefinitions = useMemo(
        () =>
            isInitialLoading
                ? null
                : pickBy(
                      allProjectParameters ?? {},
                      (definition) =>
                          definition.default_from_dimension !== undefined,
                  ),
        [allProjectParameters, isInitialLoading],
    );
    useEffect(() => {
        dispatch(
            dashboardParametersActions.setProjectDataDefaultDefinitions(
                projectDataDefaultDefinitions,
            ),
        );
    }, [projectDataDefaultDefinitions, dispatch]);

    // Mirrored like the definitions: tiles and controls read them under every other value
    const dataDefaults = useParameterDataDefaults({
        projectUuid,
        definitions: useDashboardSelector(selectDashboardParameterDefinitions),
        values: effectiveParameterValues,
        // Tiles can hold different values for one key, so each is looked up
        skipValued: false,
    });
    useEffect(() => {
        dispatch(
            dashboardParametersActions.setParameterDataDefaults(dataDefaults),
        );
    }, [dataDefaults, dispatch]);

    return null;
};

export default DashboardParametersSync;
