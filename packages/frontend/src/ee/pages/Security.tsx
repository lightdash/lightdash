import {
    assertUnreachable,
    SECURITY_ALERT_MAX_RECIPIENTS,
    SECURITY_CONTACTS_MAX_EMAILS,
    SLACK_CHANNEL_ID_REGEX,
    SLACK_USER_ID_REGEX,
    validateEmail,
    type SecurityAlerting,
    type SecurityAlertMethod,
    type SecurityContactsResults,
} from '@lightdash/common';
import {
    Button,
    Divider,
    Group,
    SegmentedControl,
    Skeleton,
    Stack,
    Switch,
    Text,
    TextInput,
} from '@mantine/core';
import {
    IconBell,
    IconExternalLink,
    IconMail,
    IconShieldLock,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { isEqual } from 'es-toolkit/compat';
import { useEffect, useMemo, useState, type FC } from 'react';
import Callout from '../../components/common/Callout';
import MantineIcon from '../../components/common/MantineIcon';
import { SettingRow } from '../../components/common/Settings/SettingLayout';
import { SettingsCard } from '../../components/common/Settings/SettingsCard';
import { SettingsPage } from '../../components/common/Settings/SettingsPage';
import {
    useSecurityContacts,
    useUpdateSecurityContacts,
} from '../features/securityContacts/useSecurityContacts';
import { ValidatedTagsInput } from '../features/securityContacts/ValidatedTagsInput';

const ADVISORIES_URL =
    'https://github.com/lightdash/lightdash/security/advisories';

type MethodChoice = SecurityAlertMethod | 'none';

const METHOD_OPTIONS: { label: string; value: MethodChoice }[] = [
    { label: 'Not set', value: 'none' },
    { label: 'Slack channel', value: 'slack_channel' },
    { label: 'Slack group DM', value: 'slack_group_dm' },
    { label: 'Email', value: 'email' },
];

const isMethodChoice = (value: string): value is MethodChoice =>
    METHOD_OPTIONS.some((option) => option.value === value);

const normalizeEmail = (value: string) => value.trim().toLowerCase();
const normalizeSlackUser = (value: string) => {
    const trimmed = value.trim();
    return trimmed.includes('@')
        ? trimmed.toLowerCase()
        : trimmed.toUpperCase();
};
const isSlackUser = (value: string) =>
    SLACK_USER_ID_REGEX.test(value) || validateEmail(value);

// Each method keeps its own draft, so switching back does not lose entries.
type AlertingDraft = {
    method: MethodChoice;
    slackChannelId: string;
    useAtHere: boolean;
    slackUsers: string[];
    emails: string[];
};

const draftFromSaved = (alerting: SecurityAlerting | null): AlertingDraft => ({
    method: alerting?.method ?? 'none',
    slackChannelId:
        alerting?.method === 'slack_channel' ? alerting.slackChannelId : '',
    useAtHere: alerting?.method === 'slack_channel' && alerting.useAtHere,
    slackUsers:
        alerting?.method === 'slack_group_dm' ? alerting.slackUsers : [],
    emails: alerting?.method === 'email' ? alerting.emails : [],
});

const alertingFromDraft = (draft: AlertingDraft): SecurityAlerting | null => {
    switch (draft.method) {
        case 'none':
            return null;
        case 'slack_channel':
            return {
                method: 'slack_channel',
                slackChannelId: draft.slackChannelId.trim().toUpperCase(),
                useAtHere: draft.useAtHere,
            };
        case 'slack_group_dm':
            return { method: 'slack_group_dm', slackUsers: draft.slackUsers };
        case 'email':
            return { method: 'email', emails: draft.emails };
        default:
            return assertUnreachable(draft.method, 'Unknown alert method');
    }
};

const alertingError = (draft: AlertingDraft): string | null => {
    switch (draft.method) {
        case 'none':
            return null;
        case 'slack_channel': {
            const id = draft.slackChannelId.trim().toUpperCase();
            if (id === '') return 'Enter the Slack channel ID';
            return SLACK_CHANNEL_ID_REGEX.test(id)
                ? null
                : 'Enter a channel ID such as C0A9MKMC5U3, not the channel name';
        }
        case 'slack_group_dm':
            return draft.slackUsers.length === 0
                ? 'Add at least one Slack user ID or email address'
                : null;
        case 'email':
            return draft.emails.length === 0
                ? 'Add at least one email address'
                : null;
        default:
            return assertUnreachable(draft.method, 'Unknown alert method');
    }
};

const SecurityContactsForm: FC<{ saved: SecurityContactsResults }> = ({
    saved,
}) => {
    const [emails, setEmails] = useState(saved.emails);
    const [draft, setDraft] = useState(() => draftFromSaved(saved.alerting));
    const [showErrors, setShowErrors] = useState(false);
    const { mutate, isLoading: isSaving } = useUpdateSecurityContacts();

    useEffect(() => {
        setEmails(saved.emails);
        setDraft(draftFromSaved(saved.alerting));
        setShowErrors(false);
    }, [saved]);

    const alerting = useMemo(() => alertingFromDraft(draft), [draft]);
    const error = alertingError(draft);
    const isDirty =
        !isEqual(emails, saved.emails) || !isEqual(alerting, saved.alerting);
    const update = (patch: Partial<AlertingDraft>) =>
        setDraft((current) => ({ ...current, ...patch }));

    const channelIdTyped = draft.slackChannelId.trim() !== '';
    const visibleError = showErrors || channelIdTyped ? error : null;

    return (
        <SettingsCard>
            <Stack gap="md">
                <SettingRow
                    icon={IconMail}
                    title="Security contacts"
                    description="Lightdash emails these addresses about critical security advisories before they are published. We strongly advise using a group address such as security@yourcompany.com."
                >
                    <Stack gap="sm" mt="sm">
                        <ValidatedTagsInput
                            aria-label="Security contact email addresses"
                            placeholder="Enter email addresses"
                            value={emails}
                            onChange={setEmails}
                            maxTags={SECURITY_CONTACTS_MAX_EMAILS}
                            normalize={normalizeEmail}
                            isValid={validateEmail}
                            invalidMessage={(value) =>
                                `'${value}' doesn't appear to be an email address`
                            }
                            error={null}
                        />
                    </Stack>
                </SettingRow>
                <Divider />
                <SettingRow
                    icon={IconBell}
                    title="Security alerts"
                    description="How Lightdash should reach you about security incidents and urgent patches."
                >
                    <Stack gap="sm" mt="sm">
                        <SegmentedControl
                            aria-label="Security alert method"
                            data={METHOD_OPTIONS}
                            value={draft.method}
                            onChange={(value) => {
                                if (!isMethodChoice(value)) return;
                                // Email starts from the advisory contacts.
                                update(
                                    value === 'email' &&
                                        draft.emails.length === 0
                                        ? {
                                              method: value,
                                              emails: emails.slice(
                                                  0,
                                                  SECURITY_ALERT_MAX_RECIPIENTS,
                                              ),
                                          }
                                        : { method: value },
                                );
                            }}
                        />
                        {draft.method === 'slack_channel' && (
                            <>
                                <TextInput
                                    label="Slack channel ID"
                                    description="In Slack, open the channel details. The ID is at the bottom of the About tab."
                                    placeholder="C0A9MKMC5U3"
                                    value={draft.slackChannelId}
                                    onChange={(event) =>
                                        update({
                                            slackChannelId:
                                                event.currentTarget.value,
                                        })
                                    }
                                    error={visibleError}
                                    autoComplete="off"
                                    spellCheck={false}
                                />
                                <Switch
                                    label="Notify the channel with @here"
                                    checked={draft.useAtHere}
                                    onChange={(event) =>
                                        update({
                                            useAtHere:
                                                event.currentTarget.checked,
                                        })
                                    }
                                />
                            </>
                        )}
                        {draft.method === 'slack_group_dm' && (
                            <ValidatedTagsInput
                                aria-label="Slack users for the security group DM"
                                label="Slack users"
                                description="Slack user IDs (such as U092PMU0X0E) or email addresses. Addresses are matched to Slack users where possible."
                                placeholder="Enter Slack user IDs or email addresses"
                                value={draft.slackUsers}
                                onChange={(slackUsers) =>
                                    update({ slackUsers })
                                }
                                maxTags={SECURITY_ALERT_MAX_RECIPIENTS}
                                normalize={normalizeSlackUser}
                                isValid={isSlackUser}
                                invalidMessage={(value) =>
                                    `'${value}' is not a Slack user ID or email address`
                                }
                                error={visibleError}
                            />
                        )}
                        {draft.method === 'email' && (
                            <ValidatedTagsInput
                                aria-label="Security alert email addresses"
                                label="Alert email addresses"
                                placeholder="Enter email addresses"
                                value={draft.emails}
                                onChange={(next) => update({ emails: next })}
                                maxTags={SECURITY_ALERT_MAX_RECIPIENTS}
                                normalize={normalizeEmail}
                                isValid={validateEmail}
                                invalidMessage={(value) =>
                                    `'${value}' doesn't appear to be an email address`
                                }
                                error={visibleError}
                            />
                        )}
                    </Stack>
                </SettingRow>
                <Group justify="space-between">
                    <Text c="dimmed" fz="xs">
                        {saved.lastConfirmedOn
                            ? `Last confirmed ${dayjs(saved.lastConfirmedOn).format('D MMM YYYY')}`
                            : 'Not confirmed yet'}
                    </Text>
                    <Button
                        variant={isDirty ? 'filled' : 'default'}
                        loading={isSaving}
                        onClick={() => {
                            if (error !== null) {
                                setShowErrors(true);
                                return;
                            }
                            mutate({ emails, alerting });
                        }}
                    >
                        {isDirty ? 'Save' : 'Confirm contacts'}
                    </Button>
                </Group>
            </Stack>
        </SettingsCard>
    );
};

const SecurityContactsContent = () => {
    const { contacts, isLoading, isNotConfigured } = useSecurityContacts();

    if (isLoading) return <Skeleton h={140} radius="md" />;

    if (isNotConfigured) {
        return (
            <Callout variant="info" title="Security contacts not set up">
                Security contacts are not set up for this license yet. Contact
                support.
            </Callout>
        );
    }

    if (!contacts) {
        return (
            <Callout variant="warning" title="Security contacts unavailable">
                Security contacts could not be loaded right now. Try again
                later.
            </Callout>
        );
    }

    return <SecurityContactsForm saved={contacts} />;
};

export default function Security() {
    return (
        <SettingsPage
            title="Security"
            description="Choose who Lightdash warns about security issues and how, and read published advisories."
        >
            <Stack gap="md">
                <SecurityContactsContent />
                <SettingsCard>
                    <SettingRow
                        icon={IconShieldLock}
                        title="Security advisories"
                        description="Published advisories list the affected and fixed versions of Lightdash. The list opens on GitHub in a new tab."
                        control={
                            <Button
                                component="a"
                                variant="default"
                                href={ADVISORIES_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                rightSection={
                                    <MantineIcon icon={IconExternalLink} />
                                }
                            >
                                View advisories
                            </Button>
                        }
                    />
                </SettingsCard>
            </Stack>
        </SettingsPage>
    );
}
