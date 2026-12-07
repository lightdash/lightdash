import {
    BigqueryAuthenticationType,
    ParameterError,
    WarehouseTypes,
    type CreateWarehouseCredentialsWithOptionalSecrets,
} from '@lightdash/common';

export const assertBigqueryAdcEnabled = (
    credentials: CreateWarehouseCredentialsWithOptionalSecrets | undefined,
    enableGCloudADC: boolean,
): void => {
    if (
        credentials?.type === WarehouseTypes.BIGQUERY &&
        credentials.authenticationType === BigqueryAuthenticationType.ADC &&
        !enableGCloudADC
    ) {
        throw new ParameterError(
            'Bigquery ADC authentication is not enabled in the configuration',
        );
    }
};
