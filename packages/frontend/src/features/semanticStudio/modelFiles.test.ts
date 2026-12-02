import { describe, expect, it } from 'vitest';
import { readProperty, writeProperty } from './fieldYaml';
import { findModelField } from './modelFiles';

const SHARED = `models:
  - name: orders # finance
    columns:
      - name: order_id
  - name: payments
    columns:
      - name: status
`;

describe('findModelField', () => {
    it('finds a field under a model whose name line carries a comment', () => {
        expect(findModelField(SHARED, 'orders', 'order_id')?.start).toBe(4);
    });
    it('never reaches into another model of a shared file', () => {
        expect(findModelField(SHARED, 'orders', 'status')).toBeNull();
        expect(findModelField(SHARED, 'customers', 'status')).toBeNull();
    });
    it('stays under models when a seed has the same name, and reads past a comment at the margin', () => {
        const file = `seeds:
  - name: orders
    columns:
      - name: id
models:
  - name: orders
# a note
    columns:
      - name: id
`;
        expect(findModelField(file, 'orders', 'id')?.start).toBe(9);
    });
    it('finds a model listed at the margin under models', () => {
        const file = 'models:\n- name: orders\n  columns:\n    - name: id\n';
        expect(findModelField(file, 'orders', 'id')?.start).toBe(4);
    });
    it('reads a file of one model whole', () => {
        expect(
            findModelField(
                'dimensions:\n  status:\n    type: string\n',
                'orders',
                'status',
            ),
        ).not.toBeNull();
    });
});

describe('writeProperty on a dbt column', () => {
    const column = '- name: status';
    it('puts a new description on the column itself', () => {
        expect(
            writeProperty(column, 'description', 'Paid or not', 'config'),
        ).toBe('- name: status\n  description: Paid or not');
    });
    it('quotes a value that would read as something other than text', () => {
        for (const value of [
            '2024-01-01',
            'yes',
            '12',
            'a: b',
            '# not a comment',
        ]) {
            expect(
                readProperty(
                    writeProperty(column, 'description', value, 'meta'),
                    'description',
                    'meta',
                ),
            ).toBe(value);
        }
        expect(
            writeProperty(column, 'description', 'Paid or not', 'meta'),
        ).toBe('- name: status\n  description: Paid or not');
    });
    it('puts a new label under the meta the file uses', () => {
        const inConfig = writeProperty(column, 'label', 'State', 'config');
        expect(inConfig).toContain('config:');
        expect(readProperty(inConfig, 'label', 'config')).toBe('State');
        expect(writeProperty(column, 'label', 'State', 'meta')).not.toContain(
            'config:',
        );
    });
});
