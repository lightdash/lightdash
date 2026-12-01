import { ActionIcon, TextInput } from '@mantine/core';
import { IconSearch, IconX } from '@tabler/icons-react';
import { useEffect, useRef, type FC } from 'react';
import MantineIcon from '../common/MantineIcon';

type SettingsSearchInputProps = {
    value: string;
    onChange: (value: string) => void;
    /** Changes each time a link asks to land in the search; null otherwise. */
    focusRequest: string | null;
};

const SettingsSearchInput: FC<SettingsSearchInputProps> = ({
    value,
    onChange,
    focusRequest,
}) => {
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (focusRequest === null) return undefined;
        // The sidebar is rendered before the page places it in the document.
        let frame = 0;
        const focusOncePlaced = () => {
            if (input.current?.isConnected) input.current.focus();
            else frame = requestAnimationFrame(focusOncePlaced);
        };
        focusOncePlaced();
        return () => cancelAnimationFrame(frame);
    }, [focusRequest]);
    const hasValue = value.length > 0;

    return (
        <TextInput
            ref={input}
            size="xs"
            placeholder="Search settings"
            aria-label="Search settings"
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
            leftSection={<MantineIcon icon={IconSearch} color="dimmed" />}
            rightSectionPointerEvents={hasValue ? 'auto' : 'none'}
            rightSection={
                hasValue ? (
                    <ActionIcon
                        aria-label="Clear search"
                        variant="transparent"
                        color="ldGray.5"
                        size="xs"
                        onClick={() => onChange('')}
                    >
                        <MantineIcon icon={IconX} />
                    </ActionIcon>
                ) : null
            }
        />
    );
};

export default SettingsSearchInput;
