import {
    BigqueryAuthenticationType,
    ParameterError,
    WarehouseTypes,
    type CreateWarehouseCredentialsWithOptionalSecrets,
} from '@lightdash/common';

export const assertBigqueryAdcEnabled = (
    credentials: CreateWarehouseCredentialsWithOptionalSecrets | undefined,
    isAdcEnabled: () => boolean,
): void => {
    if (
        credentials?.type === WarehouseTypes.BIGQUERY &&
        credentials.authenticationType === BigqueryAuthenticationType.ADC &&
        !isAdcEnabled()
    ) {
        throw new ParameterError(
            'Bigquery ADC authentication is not enabled in the configuration',
        );
    }
};
