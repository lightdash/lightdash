import { type Project } from '@lightdash/common';
import { createContext } from 'react';

export type ProjectFormContext = {
    savedProject?: Project;
    // True when the dbt form is rendering for an additional dbt source (not the
    // project's primary connection): restricts providers to git and hides
    // fields inherited from the project (dbt version, warehouse schema).
    isDbtSource?: boolean;
    isProjectExtraConnection?: boolean;
    inheritsPrimaryCredentialRequirement?: boolean;
    primaryRequiresUserCredentials?: boolean;
    // Set with isDbtSource: the project the source is being added to, for the
    // fields that read the project's own warehouse connection.
    projectUuid?: string;
    warehouseConnectionUuid?: string | null;
    dbtSourceWarehouseConnectionUuid?: string | null;
    // Onboarding: GitHub OAuth shows only the sign-in until it is connected
    revealAfterSignIn?: boolean;
    progressive?: boolean;
    hideSemanticLayerFormat?: boolean;
};

const Context = createContext<ProjectFormContext | undefined>(undefined);

export default Context;
