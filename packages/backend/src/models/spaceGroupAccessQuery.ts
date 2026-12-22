import { type Knex } from 'knex';
import { GroupTableName } from '../database/entities/groups';
import { ProjectTableName } from '../database/entities/projects';
import {
    SpaceGroupAccessTableName,
    SpaceTableName,
} from '../database/entities/spaces';

export const spaceGroupAccessQuery = (trx: Knex) =>
    trx(SpaceGroupAccessTableName)
        .innerJoin(
            SpaceTableName,
            `${SpaceTableName}.space_uuid`,
            `${SpaceGroupAccessTableName}.space_uuid`,
        )
        .innerJoin(
            ProjectTableName,
            `${ProjectTableName}.project_id`,
            `${SpaceTableName}.project_id`,
        )
        .innerJoin(GroupTableName, function joinSpaceOrganizationGroup() {
            this.on(
                `${GroupTableName}.group_uuid`,
                `${SpaceGroupAccessTableName}.group_uuid`,
            ).andOn(
                `${GroupTableName}.organization_id`,
                `${ProjectTableName}.organization_id`,
            );
        })
        .whereNull(`${SpaceTableName}.deleted_at`);
