import { type FC } from 'react';
import { GuidedTour } from '../../../../components/common/GuidedTour';
import { designModePanelTourSteps } from './steps';

/** Explains Design Mode beside the AI panel, the first time it is turned on. */
export const DesignModePanelTour: FC<{
    opened: boolean;
    onClose: () => void;
}> = ({ opened, onClose }) => (
    <GuidedTour
        steps={designModePanelTourSteps()}
        opened={opened}
        tracking={null}
        onClose={onClose}
    />
);
