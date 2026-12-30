import { type Group, type UserAttribute } from '@lightdash/common';

export type AttributeSource = { source: string; values: string[] };

// Mirrors UserAttributesModel.getAttributeValuesForOrgMember, retaining each source.
export const getAttributeSources = (
    attribute: Pick<UserAttribute, 'users' | 'groups' | 'attributeDefaults'>,
    userUuid: string,
    memberships: Pick<Group, 'uuid' | 'name'>[],
): AttributeSource[] => {
    const sources: AttributeSource[] = [];
    const add = (source: string, values: string[] | null | undefined) => {
        if (values?.length) {
            sources.push({ source, values: [...new Set(values)] });
        }
    };

    const direct = attribute.users.find((user) => user.userUuid === userUuid);
    add('Direct', direct?.values);
    for (const { uuid, name } of memberships) {
        const group = attribute.groups.find(
            (entry) => entry.groupUuid === uuid,
        );
        add(`Group: ${name}`, group?.values);
    }
    if (!sources.length) {
        add('Default', attribute.attributeDefaults);
    }
    return sources;
};
