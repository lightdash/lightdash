import { ParameterError, type ApiConnectorType } from '@lightdash/common';
import { z } from 'zod';
import {
    type LiveHttpRequest,
    type LiveRuntime,
    type StorageClient,
    type StorageItem,
    type StorageSystem,
} from '../../sdk';

export const MICROSOFT_GRAPH_VERSION = '/v1.0';
const PAGE_SIZE = '200';

/**
 * Ids in the picker: a site, a document library (drive) in it, and an
 * item in a library. Graph ids are only unique within their drive, so an
 * item's id carries its drive's.
 */
type GraphRef =
    | { kind: 'site'; siteId: string }
    | { kind: 'drive'; driveId: string }
    | { kind: 'item'; driveId: string; itemId: string };

// Site ids hold a host and GUIDs; drive ids start with b!
const SEGMENT = /^[A-Za-z0-9!_.,-]+$/;

export const toGraphId = (ref: GraphRef): string => {
    switch (ref.kind) {
        case 'site':
            return `site:${ref.siteId}`;
        case 'drive':
            return `drive:${ref.driveId}`;
        default:
            return `item:${ref.driveId}:${ref.itemId}`;
    }
};

export const readGraphId = (id: string): GraphRef | null => {
    const [kind, first, second, ...rest] = id.split(':');
    if (rest.length > 0 || !first || !SEGMENT.test(first)) return null;
    if (kind === 'site' && second === undefined) {
        return { kind, siteId: first };
    }
    if (kind === 'drive' && second === undefined) {
        return { kind, driveId: first };
    }
    if (kind === 'item' && second && SEGMENT.test(second)) {
        return { kind, driveId: first, itemId: second };
    }
    return null;
};

const driveItemSchema = z.object({
    id: z.string(),
    name: z.string(),
    size: z.number().optional(),
    cTag: z.string().optional(),
    folder: z.object({}).passthrough().optional(),
    file: z.object({ mimeType: z.string().optional() }).optional(),
    deleted: z.object({}).passthrough().optional(),
    parentReference: z
        .object({ driveId: z.string().optional(), id: z.string().optional() })
        .optional(),
});

type DriveItem = z.infer<typeof driveItemSchema>;

const pageOf = <T extends z.ZodTypeAny>(item: T) =>
    z.object({
        value: z.array(item),
        '@odata.nextLink': z.string().optional(),
    });

const sitesPageSchema = pageOf(
    z.object({
        id: z.string(),
        displayName: z.string().optional(),
        name: z.string().optional(),
    }),
);
const drivesPageSchema = pageOf(
    z.object({ id: z.string(), name: z.string().optional() }),
);
const itemsPageSchema = pageOf(driveItemSchema);

/** A request for a Graph `@odata.nextLink`, which must stay on Graph's own API. */
const toNextPageRequest = (nextLink: string): LiveHttpRequest => {
    const url = new URL(nextLink);
    if (
        url.origin !== 'https://graph.microsoft.com' ||
        !url.pathname.startsWith(`${MICROSOFT_GRAPH_VERSION}/`)
    ) {
        throw new ParameterError(
            'Microsoft Graph sent an unexpected next page',
        );
    }
    return {
        method: 'GET',
        path: url.pathname,
        rawQuery: url.search.replace(/^\?/, ''),
        body: undefined,
    };
};

const toItem = (
    driveId: string,
    parentId: string,
    item: DriveItem,
): StorageItem => ({
    id: toGraphId({ kind: 'item', driveId, itemId: item.id }),
    name: item.name,
    kind: item.folder ? 'folder' : 'file',
    parentId,
    ...(item.file?.mimeType && { mimeType: item.file.mimeType }),
    ...(item.size !== undefined && !item.folder && { size: item.size }),
});

const drivePath = (driveId: string) =>
    `${MICROSOFT_GRAPH_VERSION}/drives/${encodeURIComponent(driveId)}`;

const isNotFound = (error: unknown) =>
    error instanceof Error && error.name === 'NotFoundError';

const createMicrosoftClient = (runtime: LiveRuntime): StorageClient => {
    const list = async <V>(
        first: LiveHttpRequest,
        cursor: string | null | undefined,
        schema: z.ZodType<{ value: V[]; '@odata.nextLink'?: string }>,
    ) => {
        const page = await runtime.fetch(
            cursor ? toNextPageRequest(cursor) : first,
            schema,
        );
        return { values: page.value, cursor: page['@odata.nextLink'] ?? null };
    };
    return {
        browse: async ({ parentId, cursor }) => {
            // The root lists the sites the app can read; Graph's site search
            // needs Sites.Read.All, which Sites.Selected doesn't cover
            if (parentId === null) {
                const page = await list(
                    {
                        method: 'GET',
                        path: `${MICROSOFT_GRAPH_VERSION}/sites`,
                        query: { search: '*', $top: PAGE_SIZE },
                        body: undefined,
                    },
                    cursor,
                    sitesPageSchema,
                );
                return {
                    cursor: page.cursor,
                    items: page.values.map((site) => ({
                        id: toGraphId({ kind: 'site', siteId: site.id }),
                        name: site.displayName ?? site.name ?? site.id,
                        kind: 'folder' as const,
                        parentId: null,
                    })),
                };
            }
            const ref = readGraphId(parentId);
            if (!ref) return { items: [], cursor: null };
            if (ref.kind === 'site') {
                const page = await list(
                    {
                        method: 'GET',
                        // Site ids hold commas, which Graph reads unencoded;
                        // `readGraphId` allowed only safe characters
                        path: `${MICROSOFT_GRAPH_VERSION}/sites/${ref.siteId}/drives`,
                        body: undefined,
                    },
                    cursor,
                    drivesPageSchema,
                );
                return {
                    cursor: page.cursor,
                    items: page.values.map((drive) => ({
                        id: toGraphId({ kind: 'drive', driveId: drive.id }),
                        name: drive.name ?? 'Documents',
                        kind: 'folder' as const,
                        parentId,
                    })),
                };
            }
            const page = await list(
                {
                    method: 'GET',
                    path:
                        ref.kind === 'drive'
                            ? `${drivePath(ref.driveId)}/root/children`
                            : `${drivePath(ref.driveId)}/items/${encodeURIComponent(ref.itemId)}/children`,
                    query: { $top: PAGE_SIZE },
                    body: undefined,
                },
                cursor,
                itemsPageSchema,
            );
            return {
                cursor: page.cursor,
                items: page.values
                    .filter((item) => !item.deleted)
                    .map((item) => toItem(ref.driveId, parentId, item)),
            };
        },
        version: async (objectId) => {
            const ref = readGraphId(objectId);
            if (ref?.kind !== 'item') return null;
            let item: DriveItem;
            try {
                item = await runtime.fetch(
                    {
                        method: 'GET',
                        path: `${drivePath(ref.driveId)}/items/${encodeURIComponent(ref.itemId)}`,
                        query: {
                            $select:
                                'id,name,size,cTag,file,folder,deleted,parentReference',
                        },
                        body: undefined,
                    },
                    driveItemSchema,
                );
            } catch (error) {
                if (isNotFound(error)) return null;
                throw error;
            }
            if (item.deleted || item.folder || !item.cTag) return null;
            const parent = item.parentReference?.id;
            return {
                ...toItem(
                    ref.driveId,
                    parent
                        ? toGraphId({
                              kind: 'item',
                              driveId: ref.driveId,
                              itemId: parent,
                          })
                        : toGraphId({ kind: 'drive', driveId: ref.driveId }),
                    item,
                ),
                kind: 'file',
                // Changes whenever the file's content does, not on a rename
                version: item.cTag,
            };
        },
        download: async (file) => {
            const ref = readGraphId(file.id);
            if (ref?.kind !== 'item') {
                throw new ParameterError(`${file.name} is not a file`);
            }
            // Graph answers with a redirect to a signed download URL
            const response = await runtime.send({
                method: 'GET',
                path: `${drivePath(ref.driveId)}/items/${encodeURIComponent(ref.itemId)}/content`,
                body: undefined,
                binary: true,
            });
            if (!Buffer.isBuffer(response.body)) {
                throw new ParameterError('Microsoft Graph returned no file');
            }
            return response.body;
        },
    };
};

/**
 * OneDrive and SharePoint through Microsoft Graph, read by the customer's
 * own Entra app with app-only permissions. Workbooks are downloaded and
 * read whole: the Graph workbook API computes nothing a download doesn't.
 */
export const microsoftSystem: StorageSystem<ApiConnectorType.MICROSOFT> = {
    connect: ({ runtime }) => createMicrosoftClient(runtime),
};
