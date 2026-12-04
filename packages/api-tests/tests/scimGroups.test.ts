import { randomUUID } from 'crypto';
import { ApiClient, Body } from '../helpers/api-client';
import { login } from '../helpers/auth';
import { uniqueName } from '../helpers/test-isolation';

const apiUrl = '/api/v1';
const PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';

type ScimGroup = {
    id: string;
    displayName: string;
    members?: { value: string }[];
};

describe('SCIM Groups API', () => {
    let scim: ApiClient;
    let headers: Record<string, string>;
    const userIds: string[] = [];
    const groupIds: string[] = [];

    const memberIds = async (groupId: string) => {
        const resp = await scim.get<ScimGroup>(
            `${apiUrl}/scim/v2/Groups/${groupId}`,
            { headers },
        );
        expect(resp.status).toBe(200);
        return (resp.body.members ?? []).map((member) => member.value).sort();
    };

    const createGroup = async (memberValues: string[] = []) => {
        const resp = await scim.post<ScimGroup>(
            `${apiUrl}/scim/v2/Groups`,
            {
                schemas: [GROUP_SCHEMA],
                displayName: uniqueName('api-test scim group'),
                members: memberValues.map((value) => ({ value })),
            },
            { headers },
        );
        expect(resp.status).toBe(200);
        groupIds.push(resp.body.id);
        return resp.body.id;
    };

    const patchGroup = (groupId: string, Operations: unknown[]) =>
        scim.patch<ScimGroup>(
            `${apiUrl}/scim/v2/Groups/${groupId}`,
            { schemas: [PATCH_SCHEMA], Operations },
            { headers, failOnStatusCode: false },
        );

    beforeAll(async () => {
        const admin = await login();
        const tokenResp = await admin.post<Body<{ token: string }>>(
            `${apiUrl}/service-accounts`,
            {
                description: uniqueName('api-test scim groups'),
                expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                scopes: ['scim:manage'],
            },
        );
        expect(tokenResp.status).toBe(201);
        headers = { Authorization: `Bearer ${tokenResp.body.results.token}` };
        scim = new ApiClient();

        const created = await Promise.all(
            Array.from({ length: 25 }, async (_, index) => {
                const email = `scim-group-${randomUUID().slice(0, 8)}-${index}@example.com`;
                const resp = await scim.post<{ id: string }>(
                    `${apiUrl}/scim/v2/Users`,
                    {
                        schemas: [USER_SCHEMA],
                        userName: email,
                        name: { givenName: 'Scim', familyName: `${index}` },
                        active: true,
                        emails: [{ value: email, primary: true }],
                    },
                    { headers },
                );
                expect(resp.status).toBe(201);
                return resp.body.id;
            }),
        );
        userIds.push(...created);
    });

    afterAll(async () => {
        if (!scim) return;
        await Promise.all(
            groupIds.map((id) =>
                scim.delete(`${apiUrl}/scim/v2/Groups/${id}`, {
                    headers,
                    failOnStatusCode: false,
                }),
            ),
        );
        await Promise.all(
            userIds.map((id) =>
                scim.delete(`${apiUrl}/scim/v2/Users/${id}`, {
                    headers,
                    failOnStatusCode: false,
                }),
            ),
        );
    });

    it('keeps every member when single-member adds run in parallel', async () => {
        const groupId = await createGroup();

        const responses = await Promise.all(
            userIds.map((userId) =>
                patchGroup(groupId, [
                    { op: 'Add', path: 'members', value: [{ value: userId }] },
                ]),
            ),
        );

        expect(responses.map((resp) => resp.status)).toEqual(
            userIds.map(() => 200),
        );
        expect(await memberIds(groupId)).toEqual([...userIds].sort());
    });

    it('removes only the named members when removes run in parallel', async () => {
        const groupId = await createGroup(userIds);
        const toRemove = userIds.slice(0, 10);

        const responses = await Promise.all(
            toRemove.map((userId) =>
                patchGroup(groupId, [
                    {
                        op: 'Remove',
                        path: 'members',
                        value: [{ value: userId }],
                    },
                ]),
            ),
        );

        expect(responses.map((resp) => resp.status)).toEqual(
            toRemove.map(() => 200),
        );
        expect(await memberIds(groupId)).toEqual(userIds.slice(10).sort());
    });

    it('removes a member by filter and applies mixed operations in order', async () => {
        const [first, second, third] = userIds;
        const groupId = await createGroup([first, second]);
        const displayName = uniqueName('api-test scim renamed');

        const filterRemove = await patchGroup(groupId, [
            { op: 'remove', path: `members[value eq "${first}"]` },
        ]);
        expect(filterRemove.status).toBe(200);
        expect(await memberIds(groupId)).toEqual([second]);

        const mixed = await patchGroup(groupId, [
            { op: 'replace', path: 'displayName', value: displayName },
            { op: 'add', path: 'members', value: [{ value: third }] },
            { op: 'remove', path: `members[value eq "${second}"]` },
        ]);
        expect(mixed.status).toBe(200);
        expect(mixed.body.displayName).toBe(displayName);
        expect(await memberIds(groupId)).toEqual([third]);
    });

    it('replaces all members with PUT', async () => {
        const groupId = await createGroup(userIds.slice(0, 5));
        const replacement = userIds.slice(5, 8);

        const resp = await scim.put<ScimGroup>(
            `${apiUrl}/scim/v2/Groups/${groupId}`,
            {
                schemas: [GROUP_SCHEMA],
                displayName: uniqueName('api-test scim put'),
                members: replacement.map((value) => ({ value })),
            },
            { headers },
        );

        expect(resp.status).toBe(200);
        expect(await memberIds(groupId)).toEqual([...replacement].sort());
    });

    it('rejects unknown members and unknown groups', async () => {
        const groupId = await createGroup([userIds[0]]);

        const unknownUser = await patchGroup(groupId, [
            { op: 'add', path: 'members', value: [{ value: randomUUID() }] },
        ]);
        expect(unknownUser.status).toBe(400);
        expect(await memberIds(groupId)).toEqual([userIds[0]]);

        const unknownGroup = await patchGroup(randomUUID(), [
            { op: 'add', path: 'members', value: [{ value: userIds[0] }] },
        ]);
        expect(unknownGroup.status).toBe(404);
    });
});
