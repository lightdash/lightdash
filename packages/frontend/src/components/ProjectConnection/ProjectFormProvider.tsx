import { useMemo, type FC } from 'react';
import Context, { type ProjectFormContext } from './context';

export const ProjectFormProvider: FC<
    React.PropsWithChildren<ProjectFormContext>
> = ({
    savedProject,
    isDbtSource,
    isProjectExtraConnection,
    inheritsPrimaryCredentialRequirement,
    primaryRequiresUserCredentials,
    projectUuid,
    warehouseConnectionUuid,
    dbtSourceWarehouseConnectionUuid,
    revealAfterSignIn,
    progressive,
    hideSemanticLayerFormat,
    children,
}) => {
    const value = useMemo(
        () => ({
            savedProject,
            isDbtSource,
            isProjectExtraConnection,
            inheritsPrimaryCredentialRequirement,
            primaryRequiresUserCredentials,
            projectUuid,
            warehouseConnectionUuid,
            dbtSourceWarehouseConnectionUuid,
            revealAfterSignIn,
            progressive,
            hideSemanticLayerFormat,
        }),
        [
            savedProject,
            isDbtSource,
            isProjectExtraConnection,
            inheritsPrimaryCredentialRequirement,
            primaryRequiresUserCredentials,
            projectUuid,
            warehouseConnectionUuid,
            dbtSourceWarehouseConnectionUuid,
            revealAfterSignIn,
            progressive,
            hideSemanticLayerFormat,
        ],
    );
    return <Context.Provider value={value}>{children}</Context.Provider>;
};
