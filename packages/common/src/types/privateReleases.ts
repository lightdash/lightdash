import { z } from 'zod';

export type PrivateReleaseChange = {
    pr: number;
    commit: string;
    title: string;
    risk: 'flagged' | 'not_flagged' | 'unknown';
    releaseSafety: {
        schemaVersion: '2';
        version: string;
        [key: string]: unknown;
    } | null;
};

export type PrivateRelease = {
    version: string;
    revision: string;
    previousVersion: string | null;
    publishedAt: string;
    digest: string;
    changes: PrivateReleaseChange[] | null;
};

export type PrivateReleasesResults = {
    installedVersion: string | null;
    updatedAt: string;
    cloudVersion: string | null;
    releases: PrivateRelease[];
};

export type ApiPrivateReleasesResponse = {
    status: 'ok';
    results: PrivateReleasesResults;
};

export const PrivateReleaseVersionSchema = z
    .string()
    .max(128)
    .regex(/^\d+\.\d+\.\d+(?:-[a-z]+\.[a-z]+\.\d+\.g[0-9a-f]{12})?$/);
const revision = z.string().regex(/^[0-9a-f]{40}$/);
const unique = (values: string[]) => new Set(values).size === values.length;

// Keep registry locations in Control Center. Settings only needs the image digest.
const release = z.object({
    version: PrivateReleaseVersionSchema,
    revision,
    previousVersion: PrivateReleaseVersionSchema.nullable(),
    publishedAt: z.iso.datetime(),
    digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    changes: z
        .array(
            z
                .object({
                    pr: z.int().positive(),
                    commit: revision,
                    title: z.string().trim().min(1).max(512),
                    risk: z.enum(['flagged', 'not_flagged', 'unknown']),
                    // Control Center validates the report. Keep every field through both API reads.
                    releaseSafety: z
                        .looseObject({
                            schemaVersion: z.literal('2'),
                            version: z.string(),
                        })
                        .nullable()
                        .default(null),
                })
                .refine(
                    ({ pr, releaseSafety }) =>
                        releaseSafety === null ||
                        releaseSafety.version === `pr-${pr}`,
                ),
        )
        .max(500)
        .nullable(),
});

const feed = z.object({
    updatedAt: z.iso.datetime(),
    cloudVersion: PrivateReleaseVersionSchema.nullable(),
    releases: z
        .array(release)
        .max(100)
        .refine((items) => unique(items.map((item) => item.version))),
});

export const PrivateReleasesResponseSchema = z.object({
    status: z.literal('ok'),
    results: feed,
});

export const PrivateReleasesResultsSchema: z.ZodType<PrivateReleasesResults> =
    feed.extend({
        installedVersion: PrivateReleaseVersionSchema.nullable(),
    });
