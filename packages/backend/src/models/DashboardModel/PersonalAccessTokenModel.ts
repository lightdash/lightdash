import {
    AuthTokenPrefix,
    CreatePersonalAccessToken,
    NotFoundError,
    PersonalAccessToken,
    PersonalAccessTokenWithToken,
    SessionUser,
    UnexpectedDatabaseError,
} from '@lightdash/common';
import * as crypto from 'crypto';
import { Knex } from 'knex';
import {
    DbPersonalAccessToken,
    PersonalAccessTokenTableName,
} from '../../database/entities/personalAccessTokens';
import { hash } from '../../utils/hash';
import { PatSessionCache } from '../caches/PatSessionCache';

export class PersonalAccessTokenModel {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    static mapDbObjectToPersonalAccessToken(
        data: DbPersonalAccessToken,
    ): PersonalAccessToken {
        return {
            uuid: data.personal_access_token_uuid,
            createdAt: data.created_at,
            rotatedAt: data.rotated_at,
            lastUsedAt: data.last_used_at,
            expiresAt: data.expires_at,
            description: data.description,
        };
    }

    async getAllForUser(userId: number): Promise<PersonalAccessToken[]> {
        const rows = await this.database(PersonalAccessTokenTableName)
            .select('*')
            .where('created_by_user_id', userId);
        return rows.map(
            PersonalAccessTokenModel.mapDbObjectToPersonalAccessToken,
        );
    }

    /** Unexpired tokens held by the organization's members. */
    async countActiveForOrganization(
        organizationUuid: string,
    ): Promise<number> {
        const [{ count }] = await this.database(PersonalAccessTokenTableName)
            .innerJoin(
                'users',
                'personal_access_tokens.created_by_user_id',
                'users.user_id',
            )
            .innerJoin(
                'organization_memberships',
                'organization_memberships.user_id',
                'users.user_id',
            )
            .innerJoin(
                'organizations',
                'organizations.organization_id',
                'organization_memberships.organization_id',
            )
            .where('organizations.organization_uuid', organizationUuid)
            .andWhere((builder) => {
                void builder
                    .whereNull('personal_access_tokens.expires_at')
                    .orWhere(
                        'personal_access_tokens.expires_at',
                        '>',
                        new Date(),
                    );
            })
            .count<{ count: string }[]>('* as count');
        return Number(count);
    }

    async getUserToken({
        userUuid,
        tokenUuid,
    }: {
        userUuid: string;
        tokenUuid: string;
    }): Promise<PersonalAccessToken & { cliOAuthPatCompat: boolean }> {
        const row = await this.database(PersonalAccessTokenTableName)
            .leftJoin(
                'users',
                'personal_access_tokens.created_by_user_id',
                'users.user_id',
            )
            .select('personal_access_tokens.*')
            .where('users.user_uuid', userUuid)
            .andWhere(
                'personal_access_tokens.personal_access_token_uuid',
                tokenUuid,
            )
            .first();
        if (row === undefined) {
            throw new NotFoundError('Personal access token not found');
        }
        return {
            ...PersonalAccessTokenModel.mapDbObjectToPersonalAccessToken(row),
            cliOAuthPatCompat: row.cli_oauth_pat_compat === true,
        };
    }

    async updateUsedDate(personalAccessTokenUuid: string): Promise<void> {
        await this.database(PersonalAccessTokenTableName)
            .update({
                last_used_at: new Date(),
            })
            .where('personal_access_token_uuid', personalAccessTokenUuid);
    }

    async rotate({
        personalAccessTokenUuid,
        expiresAt,
    }: {
        personalAccessTokenUuid: string;
        expiresAt: Date;
    }): Promise<PersonalAccessTokenWithToken> {
        const token = crypto.randomBytes(16).toString('hex');
        const tokenHash = await hash(token);
        const [row] = await this.database(PersonalAccessTokenTableName)
            .update({
                rotated_at: new Date(),
                expires_at: expiresAt,
                token_hash: tokenHash,
            })
            .where('personal_access_token_uuid', personalAccessTokenUuid)
            .returning('*');
        PatSessionCache.invalidate();
        return {
            ...PersonalAccessTokenModel.mapDbObjectToPersonalAccessToken(row),
            token,
        };
    }

    /*
    Generates a new token and saves it
    */
    async create(
        user: Pick<SessionUser, 'userId'>,
        data: CreatePersonalAccessToken,
        options: { cliOAuthPatCompat?: boolean } = {},
    ): Promise<PersonalAccessTokenWithToken> {
        const token = `${AuthTokenPrefix.PERSONAL_ACCESS_TOKEN}${crypto
            .randomBytes(16)
            .toString('hex')}`;
        return this.save(
            user,
            {
                ...data,
                token,
            },
            options,
        );
    }

    /*
    Save an already generated token
    it might be provided by the user, or generated automatically on this.create
    */
    async save(
        user: Pick<SessionUser, 'userId'>,
        data: CreatePersonalAccessToken & { token: string },
        { cliOAuthPatCompat = false }: { cliOAuthPatCompat?: boolean } = {},
    ): Promise<PersonalAccessTokenWithToken> {
        const tokenHash = await hash(data.token);
        const [row] = await this.database(PersonalAccessTokenTableName)
            .insert({
                created_by_user_id: user.userId,
                expires_at: data.expiresAt,
                description: data.description,
                token_hash: tokenHash,
                ...(cliOAuthPatCompat ? { cli_oauth_pat_compat: true } : {}),
            })
            .returning('*');
        if (row === undefined) {
            throw new UnexpectedDatabaseError(
                'Could not create personal access token',
            );
        }
        return {
            ...PersonalAccessTokenModel.mapDbObjectToPersonalAccessToken(row),
            token: data.token,
        };
    }

    async deleteAllTokensForUser(userId: number): Promise<void> {
        await this.database(PersonalAccessTokenTableName)
            .delete()
            .where('created_by_user_id', userId);
        PatSessionCache.invalidate();
    }

    async delete(personalAccessTokenUuid: string): Promise<void> {
        await this.database(PersonalAccessTokenTableName)
            .delete()
            .where('personal_access_token_uuid', personalAccessTokenUuid);
        PatSessionCache.invalidate();
    }
}
