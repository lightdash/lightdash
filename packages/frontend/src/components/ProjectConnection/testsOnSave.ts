import {
    SnowflakeAuthenticationType,
    WarehouseTypes,
    type CreateWarehouseCredentials,
} from '@lightdash/common';

export const testsOnSave = (credentials: CreateWarehouseCredentials) =>
    !(
        credentials.type === WarehouseTypes.SNOWFLAKE &&
        credentials.authenticationType === SnowflakeAuthenticationType.NONE
    );
