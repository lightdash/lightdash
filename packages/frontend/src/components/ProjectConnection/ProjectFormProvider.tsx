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
        ],
    );
    return <Context.Provider value={value}>{children}</Context.Provider>;
};
