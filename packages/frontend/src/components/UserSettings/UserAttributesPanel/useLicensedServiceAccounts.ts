import { useServiceAccounts } from '../../../ee/features/serviceAccounts/useServiceAccounts';
import useHealth from '../../../hooks/health/useHealth';

// A disabled query still returns cached data, so the licence is checked again on read
export const useLicensedServiceAccounts = () => {
    const { data: health } = useHealth();
    const isLicensed = health?.license?.valid === true;
    const { listAccounts } = useServiceAccounts({ enabled: isLicensed });
    return isLicensed ? listAccounts.data : undefined;
};
