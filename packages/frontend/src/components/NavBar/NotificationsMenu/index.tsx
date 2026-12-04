import { subject } from '@casl/ability';
import {
    assertUnreachable,
    LightdashMode,
    NOTIFICATION_SETTINGS_PATH,
    type Notification,
    NotificationResourceType,
    ValidationErrorType,
    type ValidationResponse,
} from '@lightdash/common';
import { getDefaultZIndex, Menu } from '@mantine/core';
import { IconBell, IconSettings } from '@tabler/icons-react';
import { type FC, useMemo } from 'react';
import { Link } from 'react-router';
import { useAiAgentOrgPermission } from '../../../ee/features/aiCopilot/hooks/useAiAgentPermission';
import { useContentReviewAvailability } from '../../../ee/features/contentReview/hooks/useContentReviewAvailability';
import { useDashboardCommentsCheck } from '../../../features/comments';
import {
    AiCreditAllowanceNotifications,
    AiReviewNotifications,
    ContentReviewNotifications,
    DashboardCommentsNotifications,
    useGetNotifications,
} from '../../../features/notifications';
import { InAppNotificationItem } from '../../../features/notifications/components/InAppNotificationItem';
import { useMarkAllNotificationsRead } from '../../../features/notifications/hooks/useNotifications';
import {
    useValidation,
    useValidationNotificationChecker,
    useValidationUserAbility,
} from '../../../hooks/validation/useValidation';
import useApp from '../../../providers/App/useApp';
import MantineIcon from '../../common/MantineIcon';
import { useNavBarMenuProps } from '../NavBarPortalContext';
import { useNavLayout, useNavTriggerMenuProps } from '../NavLayoutContext';
import { NotificationInbox } from './NotificationInbox';
import classes from './NotificationsMenu.module.css';
import { ValidationErrorNotification } from './ValidationErrorNotification';

type InboxNotification =
    | Notification
    | {
          resourceType: 'validation';
          notificationId: string;
          viewed: boolean;
          createdAt: Date;
          errors: ValidationResponse[];
      };

export const NotificationsMenu: FC<{
    projectUuid: string;
    withLabel?: boolean;
}> = ({ projectUuid, withLabel = false }) => {
    const menuProps = useNavBarMenuProps();
    const triggerMenuProps = useNavTriggerMenuProps();
    const { Trigger } = useNavLayout();
    const { health, user } = useApp();

    // Validator notifications
    const { data: validationData } = useValidation(projectUuid, user, false);

    const canUserManageValidations = useValidationUserAbility(projectUuid);
    const [hasReadValidationNotification, setHasReadValidationNotification] =
        useValidationNotificationChecker();

    // Dashboard comments notifications
    const { canViewDashboardComments } = useDashboardCommentsCheck(user?.data);
    const { data: dashboardCommentsNotifications } = useGetNotifications(
        NotificationResourceType.DashboardComments,
        canViewDashboardComments,
    );
    const canViewAiReviews = useAiAgentOrgPermission({ action: 'manage' });
    const { data: aiReviewNotifications } = useGetNotifications(
        NotificationResourceType.AiReview,
        !!canViewAiReviews,
    );
    const { isAvailable: canViewContentReviews } =
        useContentReviewAvailability();
    const { data: contentReviewNotifications } = useGetNotifications(
        NotificationResourceType.ContentReview,
        canViewContentReviews,
    );
    const isOrgAdmin =
        user.data?.ability?.can(
            'manage',
            subject('Organization', {
                organizationUuid: user.data.organizationUuid,
            }),
        ) ?? false;
    // Allowance alerts only exist for organizations with a credit contract, so admins can always fetch them.
    const canViewAiCreditAlerts = isOrgAdmin;
    const { data: aiCreditAllowanceNotifications } = useGetNotifications(
        NotificationResourceType.AiCreditAllowance,
        canViewAiCreditAlerts,
    );
    const { data: inAppNotifications } = useGetNotifications(
        NotificationResourceType.InApp,
        !!user.data?.userUuid,
    );
    const markAllRead = useMarkAllNotificationsRead();
    const notifications = useMemo(() => {
        const items: InboxNotification[] = [
            ...(inAppNotifications ?? []),
            ...(canViewDashboardComments
                ? (dashboardCommentsNotifications ?? [])
                : []),
            ...(canViewAiReviews ? (aiReviewNotifications ?? []) : []),
            ...(canViewContentReviews
                ? (contentReviewNotifications ?? [])
                : []),
            ...(canViewAiCreditAlerts
                ? (aiCreditAllowanceNotifications ?? [])
                : []),
        ];
        const errors = validationData?.filter(
            (v) => v.errorType !== ValidationErrorType.ChartConfiguration,
        );
        if (canUserManageValidations && errors?.length) {
            items.push({
                resourceType: 'validation',
                notificationId: 'validation',
                createdAt: errors[0].createdAt,
                viewed: hasReadValidationNotification,
                errors,
            });
        }
        return items.sort(
            (a, b) =>
                new Date(b.createdAt).getTime() -
                new Date(a.createdAt).getTime(),
        );
    }, [
        inAppNotifications,
        canViewDashboardComments,
        dashboardCommentsNotifications,
        canViewAiReviews,
        aiReviewNotifications,
        canViewContentReviews,
        contentReviewNotifications,
        canViewAiCreditAlerts,
        aiCreditAllowanceNotifications,
        validationData,
        canUserManageValidations,
        hasReadValidationNotification,
    ]);

    const markAllAsRead = () => {
        const unread = notifications.filter((n) => !n.viewed);
        if (unread.some((n) => n.resourceType === 'validation'))
            setHasReadValidationNotification();
        markAllRead.mutate(
            unread.filter(
                (n): n is Notification => n.resourceType !== 'validation',
            ),
        );
    };

    const renderNotification = (notification: InboxNotification) => {
        switch (notification.resourceType) {
            case 'validation':
                return (
                    <ValidationErrorNotification
                        projectUuid={projectUuid}
                        validationData={notification.errors}
                        viewed={notification.viewed}
                        onRead={setHasReadValidationNotification}
                    />
                );
            case NotificationResourceType.InApp:
                return <InAppNotificationItem notification={notification} />;
            case NotificationResourceType.DashboardComments:
                return (
                    <DashboardCommentsNotifications
                        notifications={[notification]}
                        projectUuid={projectUuid}
                    />
                );
            case NotificationResourceType.AiReview:
                return <AiReviewNotifications notifications={[notification]} />;
            case NotificationResourceType.ContentReview:
                return (
                    <ContentReviewNotifications
                        notifications={[notification]}
                    />
                );
            case NotificationResourceType.AiCreditAllowance:
                return (
                    <AiCreditAllowanceNotifications
                        notifications={[notification]}
                    />
                );
            default:
                return assertUnreachable(
                    notification,
                    'Unknown notification type',
                );
        }
    };

    const shouldDisplayMenu =
        !!inAppNotifications?.length ||
        canViewDashboardComments ||
        canUserManageValidations ||
        canViewAiReviews ||
        canViewContentReviews ||
        canViewAiCreditAlerts;

    return shouldDisplayMenu ? (
        <Menu
            width={420}
            position="bottom-end"
            arrowOffset={16}
            offset={-2}
            zIndex={getDefaultZIndex('max')}
            {...menuProps}
            {...triggerMenuProps}
        >
            <Menu.Target>
                <Trigger
                    variant="icon"
                    withLabel={withLabel}
                    icon={<MantineIcon icon={IconBell} />}
                    label="Notifications"
                    hasIndicator={notifications.some((n) => !n.viewed)}
                    badge={null}
                />
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
                <NotificationInbox
                    items={notifications}
                    renderItem={renderNotification}
                    onMarkAllRead={markAllAsRead}
                    markingRead={markAllRead.isLoading}
                    markReadFailed={markAllRead.isError}
                />
                {health.data?.mode !== LightdashMode.DEMO && (
                    <Menu.Item
                        component={Link}
                        to={NOTIFICATION_SETTINGS_PATH}
                        className={classes.settings}
                        leftSection={<MantineIcon icon={IconSettings} />}
                    >
                        Manage notifications
                    </Menu.Item>
                )}
            </Menu.Dropdown>
        </Menu>
    ) : null;
};
