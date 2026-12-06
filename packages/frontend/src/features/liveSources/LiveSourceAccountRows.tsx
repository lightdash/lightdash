/**
 * The account a token source reads: one field, or the few an integration
 * splits it into, such as Sentry's organization and projects. Either way the
 * form holds one account id.
 */
import { Code, Group, TagsInput, TextInput } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { SettingsRow, SettingsValue } from './LiveSourceSettingsRows';
import classes from './LiveSourceSettingsRows.module.css';
import { type AccountParts } from './tokenLiveSource';

type Props = {
    field: {
        label: string;
        description: string;
        placeholder: string;
        parts?: AccountParts;
    };
    value: string;
    onChange: (value: string) => void;
    /** The form's error for the whole account id. */
    error: ReactNode;
    width: number;
    isEditing?: boolean;
    autoFocus?: boolean;
};

const toTags = (value: string) => (value ? value.split(',') : []);

const Saved: FC<{ values: string[] }> = ({ values }) =>
    values.length > 0 ? (
        <Group gap={4} justify="flex-end" maw={320}>
            {values.map((value) => (
                <Code key={value} fz="xs">
                    {value}
                </Code>
            ))}
        </Group>
    ) : (
        <SettingsValue isEmpty>Not set</SettingsValue>
    );

export const LiveSourceAccountRows: FC<Props> = ({
    field,
    value,
    onChange,
    error,
    width,
    isEditing = true,
    autoFocus = false,
}) => {
    const { parts } = field;
    if (!parts) {
        return (
            <SettingsRow label={field.label} hint={field.description}>
                {isEditing ? (
                    <TextInput
                        w={width}
                        size="xs"
                        aria-label={field.label}
                        placeholder={field.placeholder}
                        autoComplete="off"
                        data-autofocus={autoFocus || undefined}
                        value={value}
                        onChange={(event) =>
                            onChange(event.currentTarget.value)
                        }
                        error={error}
                    />
                ) : (
                    <Saved values={value ? [value] : []} />
                )}
            </SettingsRow>
        );
    }
    const values = parts.split(value);
    const set = (index: number, next: string) => {
        const cleaned = parts.fields[index].clean?.(next) ?? next;
        onChange(
            parts.join(values.map((part, i) => (i === index ? cleaned : part))),
        );
    };
    // Each field owns its part of the error; the last one takes the rest
    const failing = parts.fields.map(
        (part, index) => !part.isValid(values[index] ?? ''),
    );
    const errorOf = (index: number) => {
        if (!error) return undefined;
        if (failing[index]) return parts.fields[index].invalidMessage;
        return !failing.some(Boolean) && index === parts.fields.length - 1
            ? error
            : undefined;
    };
    return (
        <>
            {parts.fields.map((part, index) => {
                const partValue = values[index] ?? '';
                return (
                    <SettingsRow
                        key={part.label}
                        label={part.label}
                        hint={part.description}
                    >
                        {!isEditing ? (
                            <Saved
                                values={
                                    part.kind === 'tags'
                                        ? toTags(partValue)
                                        : partValue
                                          ? [partValue]
                                          : []
                                }
                            />
                        ) : part.kind === 'tags' ? (
                            <TagsInput
                                w={width}
                                size="xs"
                                classNames={{ inputField: classes.tagsField }}
                                aria-label={part.label}
                                placeholder={
                                    partValue ? undefined : part.placeholder
                                }
                                splitChars={[',', ' ']}
                                value={toTags(partValue)}
                                onChange={(tags) => set(index, tags.join(','))}
                                error={errorOf(index)}
                            />
                        ) : (
                            <TextInput
                                w={width}
                                size="xs"
                                aria-label={part.label}
                                placeholder={part.placeholder}
                                autoComplete="off"
                                data-autofocus={
                                    (autoFocus && index === 0) || undefined
                                }
                                value={partValue}
                                onChange={(event) =>
                                    set(index, event.currentTarget.value)
                                }
                                error={errorOf(index)}
                            />
                        )}
                    </SettingsRow>
                );
            })}
        </>
    );
};
