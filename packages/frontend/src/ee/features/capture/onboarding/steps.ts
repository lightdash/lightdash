import { type GuidedTourStep } from '../../../../components/common/GuidedTour';

/** `panel`: a dashboard beside the AI panel, which holds the switch and the words. */
export type DesignModeSurface = 'dashboard' | 'builder' | 'app' | 'panel';

/** `data-tour` value on each surface's Design Mode button. */
export const DESIGN_MODE_BUTTON_TOUR_ID = 'design-mode-button';
/** `data-tour` values on the toolbar and its voice button. */
export const DESIGN_MODE_TOOLBAR_TOUR_ID = 'design-mode-toolbar';
export const DESIGN_MODE_VOICE_TOUR_ID = 'design-mode-voice';
/** From this step on the tour needs the toolbar, so it turns the mode on. */
export const FIRST_TOOLBAR_STEP = 1;

const THREADS = {
    title: 'Conversational threads',
    body: 'Each new set of marks gets its own bubble. You can carry on threads by opening them and using the hotkey to add more marks and voice transcriptions.',
};

const AFTER_SEND: Record<DesignModeSurface, { title: string; body: string }> = {
    dashboard: THREADS,
    app: THREADS,
    panel: {
        title: 'One thread',
        body: 'Your marks go into the thread that is open in the AI panel. Start a new thread there to keep a topic apart.',
    },
    builder: {
        title: 'Send your marks to the builder',
        body: 'Each bubble waits in a tray under the preview. Mark as many things as you like, then send them to the builder together as one prompt.',
    },
};

/** What the tour beside the AI panel explains, once the mode is on there. */
export const designModePanelTourSteps = (): GuidedTourStep[] =>
    designModeTourSteps('panel').slice(FIRST_TOOLBAR_STEP);

/** The first-run tour for Design Mode on one surface. */
export const designModeTourSteps = (
    surface: DesignModeSurface,
): GuidedTourStep[] => {
    const inPanel = surface === 'panel';
    return [
        {
            target: `[data-tour="${DESIGN_MODE_BUTTON_TOUR_ID}"]`,
            title: 'Meet Design Mode',
            body: inPanel
                ? 'Mark or annotate UI elements to design content or request analysis. Turn it on from this menu.'
                : 'Mark or annotate UI elements to design content or request analysis. Press this button to turn it on.',
        },
        {
            target: `[data-tour="${DESIGN_MODE_TOOLBAR_TOUR_ID}"]`,
            title: 'Hold Option/Alt to mark',
            body: inPanel
                ? 'Use the hotkey to activate the marker. Once activated you can select elements or annotate the UI. On releasing the hotkey your marks wait in the AI panel, ready to go out with your question.'
                : 'Use the hotkey to activate the marker. Once activated you can select elements or annotate the UI. On releasing the hotkey an agent bubble opens with your context added to it automatically.',
        },
        {
            target: `[data-tour="${DESIGN_MODE_VOICE_TOUR_ID}"]`,
            title: 'Voice Mode',
            body: inPanel
                ? 'When toggled on, using the hotkey will also activate the microphone, and anything you say while making annotations is transcribed and sent to the open thread on release.'
                : 'When toggled on, using the hotkey will also activate the microphone, and anything you say while making annotations will be automatically transcribed to the agent bubble opened on release.',
        },
        { target: null, ...AFTER_SEND[surface] },
    ];
};
