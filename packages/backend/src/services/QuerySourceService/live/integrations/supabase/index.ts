import { ApiConnectorType, LIVE_INTEGRATION_CATALOG } from '@lightdash/common';
import { defineLiveIntegration } from '../../sdk';
import { supabaseCatalog } from './catalog';
import { supabaseConnection } from './connection';
import { supabaseModels } from './models';
import { supabaseQuery } from './query';
import { supabaseSpec } from './spec';

export const supabaseIntegration = defineLiveIntegration({
    connector: ApiConnectorType.SUPABASE,
    label: LIVE_INTEGRATION_CATALOG[ApiConnectorType.SUPABASE].messageLabel,
    connection: supabaseConnection,
    catalog: supabaseCatalog,
    models: supabaseModels,
    query: supabaseQuery,
    spec: supabaseSpec,
});
