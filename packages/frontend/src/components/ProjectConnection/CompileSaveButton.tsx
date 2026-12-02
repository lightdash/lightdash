import { Button, type ButtonProps } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import confetti from 'canvas-confetti';
import {
    useContext,
    useEffect,
    useRef,
    type FC,
    type MouseEventHandler,
} from 'react';
import MantineIcon from '../common/MantineIcon';
import { CompileFeedbackContext } from './compileFeedback';
import classes from './CompileSaveButton.module.css';

export const CompileSaveButton: FC<
    ButtonProps & {
        type?: 'button' | 'submit';
        onClick?: MouseEventHandler<HTMLButtonElement>;
    }
> = ({ loading, children, ...props }) => {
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

    if (justCompiled) {
        return (
            <Button
                ref={ref}
                {...props}
                color="green"
                className={classes.compiled}
                leftSection={<MantineIcon icon={IconCheck} />}
            >
                Compiled
            </Button>
        );
    }

    return (
        <Button ref={ref} loading={loading || compiling} {...props}>
            {children}
        </Button>
    );
};
