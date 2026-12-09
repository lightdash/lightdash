import { Knex } from 'knex';
import { LightdashSecrets } from '../config/parseConfig';
import Logger from '../logging/logger';
import { deprecatedHash, hashWithSecret } from './hash';

type TokenHashRow = { token_hash: string };

export type TokenHashMatch<Row extends TokenHashRow> = {
    row: Row;
    activeTokenHash: string;
};

// Fallback hashes are derived only after an active/legacy miss. The second
// query repeats the active hash so a row re-keyed concurrently still matches.
export async function findByTokenHashWithKeyring<Row extends TokenHashRow>(
    token: string,
    secrets: LightdashSecrets,
    findRowsByTokenHashes: (tokenHashes: string[]) => Promise<Row[]>,
): Promise<TokenHashMatch<Row> | undefined> {
    const activeTokenHash = await hashWithSecret(token, secrets.active);
    const legacyTokenHash = deprecatedHash(token);
    const pickPreferred = (rows: Row[], preference: string[]) =>
        preference
            .map((tokenHash) => rows.find((r) => r.token_hash === tokenHash))
            .find((match) => match !== undefined);

    const activeRows = await findRowsByTokenHashes([
        activeTokenHash,
        legacyTokenHash,
    ]);
    let row = pickPreferred(activeRows, [activeTokenHash, legacyTokenHash]);
    if (row === undefined && secrets.fallbacks.length > 0) {
        const fallbackTokenHashes = await Promise.all(
            secrets.fallbacks.map((secret) => hashWithSecret(token, secret)),
        );
        const preference = [
            activeTokenHash,
            ...fallbackTokenHashes,
            legacyTokenHash,
        ];
        row = pickPreferred(
            await findRowsByTokenHashes(preference),
            preference,
        );
    }
    return row === undefined ? undefined : { row, activeTokenHash };
}

// Compare-and-swap on the previous hash; best-effort, never fails the caller.
export async function reKeyTokenHash(
    database: Knex,
    {
        table,
        primaryKeyColumn,
        primaryKey,
        previousTokenHash,
        activeTokenHash,
    }: {
        table: string;
        primaryKeyColumn: string;
        primaryKey: string;
        previousTokenHash: string;
        activeTokenHash: string;
    },
): Promise<void> {
    if (previousTokenHash === activeTokenHash) {
        return;
    }
    try {
        await database(table)
            .where(primaryKeyColumn, primaryKey)
            .andWhere('token_hash', previousTokenHash)
            .update({ token_hash: activeTokenHash });
    } catch (error) {
        Logger.warn(`Failed to re-key token hash in ${table}`, {
            primaryKey,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
