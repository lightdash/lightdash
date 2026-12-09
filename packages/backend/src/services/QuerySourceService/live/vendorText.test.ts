import { ApiConnectorType } from '@lightdash/common';
import { getLiveExtension } from './explores/source';
import {
    MAX_VENDOR_DESCRIPTION_LENGTH,
    MAX_VENDOR_LABEL_LENGTH,
    toVendorText,
    withShortVendorText,
} from './vendorText';

const LONG = `Order notes.\n\nSecond paragraph​\u0007 ${'x'.repeat(5_000)}`;

describe('toVendorText', () => {
    it('keeps short text as it is', () => {
        expect(toVendorText('Amount in USD', 500)).toBe('Amount in USD');
    });

    it('cuts long text and puts it on one line without invisible characters', () => {
        const text = toVendorText(LONG, 500);
        expect(text).toHaveLength(500);
        expect(text.startsWith('Order notes. Second paragraph x')).toBe(true);
        expect(text.endsWith('…')).toBe(true);
    });

    it('keeps the joiners that scripts and emoji are written with', () => {
        expect(toVendorText('می\u200cخواهم 👨\u200d👩', 500)).toBe(
            'می\u200cخواهم 👨\u200d👩',
        );
        expect(toVendorText('a\u202eb\u{e0041}c', 500)).toBe('a b c');
    });
});

describe('withShortVendorText', () => {
    it('caps every label and description, however deep, and nothing else', () => {
        const found = withShortVendorText({
            catalog: {
                tables: [
                    {
                        name: 'orders',
                        apiName: LONG,
                        label: LONG,
                        description: LONG,
                        columns: [
                            {
                                key: 'status',
                                description: LONG,
                                options: [{ value: LONG, label: LONG }],
                            },
                        ],
                    },
                ],
            },
            explores: [
                {
                    name: 'orders',
                    dimensions: [{ valueLabels: { open: LONG }, count: 3 }],
                },
            ],
        });
        const [table] = found.catalog.tables;
        expect(table.label).toHaveLength(MAX_VENDOR_LABEL_LENGTH);
        expect(table.description).toHaveLength(MAX_VENDOR_DESCRIPTION_LENGTH);
        expect(table.apiName).toBe(LONG);
        expect(table.columns[0].description).toHaveLength(
            MAX_VENDOR_DESCRIPTION_LENGTH,
        );
        expect(table.columns[0].options[0]).toEqual({
            value: LONG,
            label: expect.stringMatching(
                /^Order notes\. Second paragraph x+…$/,
            ),
        });
        expect(found.explores[0].dimensions[0]).toEqual({
            valueLabels: { open: table.label },
            count: 3,
        });
    });
});

describe('a scanned Supabase table', () => {
    it("reaches the catalog and explores with its columns' comments cut short", () => {
        const extension = getLiveExtension(ApiConnectorType.SUPABASE, {
            scan: {
                at: '2026-01-01T00:00:00.000Z',
                metadata: {
                    tables: {
                        orders: {
                            properties: {
                                note: { type: 'string', description: LONG },
                            },
                        },
                    },
                },
            },
        } as never);
        const serialized = JSON.stringify(extension);
        expect(serialized).toContain('Order notes. Second paragraph');
        expect(serialized).not.toContain('x'.repeat(600));
        expect(serialized).not.toContain('\\n');
        expect(serialized).not.toContain('\\u200b');
    });
});
