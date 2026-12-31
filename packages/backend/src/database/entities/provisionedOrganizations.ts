import { Knex } from 'knex';

export type DbProvisionedOrganization = {
    organization_uuid: string;
    provisioner_subject: string;
    member_user_uuids: string[];
    created_at: Date;
};

type DbProvisionedOrganizationInsert = Pick<
    DbProvisionedOrganization,
    'organization_uuid' | 'provisioner_subject'
>;

type DbProvisionedOrganizationUpdate = {
    member_user_uuids: Knex.Raw;
};

export type ProvisionedOrganizationsTable = Knex.CompositeTableType<
    DbProvisionedOrganization,
    DbProvisionedOrganizationInsert,
    DbProvisionedOrganizationUpdate
>;

export const ProvisionedOrganizationsTableName = 'provisioned_organizations';
