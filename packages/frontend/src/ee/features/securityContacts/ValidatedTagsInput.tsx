import { TagsInput } from '@mantine/core';
import { useRef, useState, type FC } from 'react';

type Props = {
    'aria-label': string;
    label?: string;
    description?: string;
    placeholder: string;
    value: string[];
    onChange: (values: string[]) => void;
    maxTags: number;
    normalize: (value: string) => string;
    isValid: (value: string) => boolean;
    invalidMessage: (value: string) => string;
    // An error owned by the parent form, shown when the field has none.
    error: string | null;
};

export const ValidatedTagsInput: FC<Props> = ({
    normalize,
    isValid,
    invalidMessage,
    onChange,
    error,
    placeholder,
    value,
    ...props
}) => {
    const [search, setSearch] = useState('');
    const [validationError, setValidationError] = useState<string>();
    // Text that is not valid yet goes back into the field, never away.
    const keptText = useRef<string | null>(null);

    return (
        <TagsInput
            {...props}
            placeholder={value.length === 0 ? placeholder : ''}
            value={value}
            error={validationError || error}
            allowDuplicates={false}
            splitChars={[',', ' ']}
            // Keep browser and password-manager helpers out of the field:
            // they take focus mid-entry.
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            data-form-type="other"
            searchValue={search}
            onSearchChange={(next) => {
                // The input clears itself after every commit, before or
                // after onChange depending on the path.
                if (next === '' && keptText.current !== null) {
                    setSearch(keptText.current);
                    return;
                }
                setSearch(next);
                if (next !== '') setValidationError(undefined);
            }}
            onChange={(values) => {
                const next = values.map(normalize);
                const invalid = next.find((entry) => !isValid(entry));
                if (invalid !== undefined) {
                    keptText.current = invalid;
                    setSearch(invalid);
                    queueMicrotask(() => {
                        keptText.current = null;
                    });
                }
                setValidationError(
                    invalid !== undefined ? invalidMessage(invalid) : undefined,
                );
                onChange([...new Set(next.filter(isValid))]);
            }}
        />
    );
};
