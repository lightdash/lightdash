import { Button, type ButtonProps } from '@mantine/core';
import confetti from 'canvas-confetti';
import {
    useContext,
    useEffect,
    useRef,
    type FC,
    type MouseEventHandler,
} from 'react';
import { CompileFeedbackContext } from './compileFeedback';

export const CompileSaveButton: FC<
    ButtonProps & {
        type?: 'button' | 'submit';
        onClick?: MouseEventHandler<HTMLButtonElement>;
    }
> = ({ loading, ...props }) => {
    const { compiling, justCompiled } = useContext(CompileFeedbackContext);
    const ref = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!justCompiled || !ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        void confetti({
            disableForReducedMotion: true,
            particleCount: 80,
            spread: 70,
            startVelocity: 30,
            gravity: 0.9,
            ticks: 160,
            origin: {
                x: (rect.left + rect.width / 2) / window.innerWidth,
                y: (rect.top + rect.height / 2) / window.innerHeight,
            },
        });
    }, [justCompiled]);

    return <Button ref={ref} loading={loading || compiling} {...props} />;
};
