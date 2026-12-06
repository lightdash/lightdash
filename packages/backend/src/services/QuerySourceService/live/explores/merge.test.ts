import { parse } from 'yaml';
import { mergeLiveModelYaml } from './merge';

const generated = `type: model
name: posthog_events
label: Events
dimensions:
  - name: event
    label: Event name
    type: string
  - name: browser
    label: Browser
    type: string
metrics:
  - name: event_count
    label: Events
    type: count
`;

const edit = (from: string, to: string, yaml = generated) => {
    if (!yaml.includes(from)) throw new Error(`"${from}" is not in the YAML`);
    return yaml.replace(from, to);
};

const merge = (stored: string, after: string) =>
    parse(mergeLiveModelYaml({ stored, before: generated, after }));

describe('mergeLiveModelYaml', () => {
    it('applies an edited label to YAML saved by hand and keeps the hand edits', () => {
        const stored = edit('    label: Browser\n', '    label: Web browser\n');
        expect(
            merge(stored, edit('label: Events\ndim', 'label: Tracked\ndim')),
        ).toEqual(
            parse(
                edit(
                    'label: Events\ndim',
                    'label: Tracked\ndim',
                    edit('    label: Browser\n', '    label: Web browser\n'),
                ),
            ),
        );
    });

    it('changes only the edited key of a field the YAML also edited', () => {
        const stored = edit(
            '    label: Browser\n',
            '    label: Browser\n    description: Set by hand\n',
        );
        expect(
            merge(stored, edit('    label: Browser\n', '    label: Agent\n'))
                .dimensions[1],
        ).toEqual({
            name: 'browser',
            label: 'Agent',
            type: 'string',
            description: 'Set by hand',
        });
    });

    it('adds a field switched on after the field it follows in the generated YAML', () => {
        const after = edit(
            '  - name: browser\n',
            '  - name: os\n    label: OS\n    type: string\n  - name: browser\n',
        );
        expect(
            merge(generated, after).dimensions.map(
                ({ name }: { name: string }) => name,
            ),
        ).toEqual(['event', 'os', 'browser']);
    });

    it('removes a field switched off and adds one switched on', () => {
        const after = edit(
            '  - name: browser\n    label: Browser\n    type: string\n',
            '  - name: os\n    label: OS\n    type: string\n',
        );
        expect(
            merge(generated, after).dimensions.map(
                ({ name }: { name: string }) => name,
            ),
        ).toEqual(['event', 'os']);
    });

    it("doesn't bring back a field the YAML removed by hand", () => {
        const stored = edit(
            '  - name: browser\n    label: Browser\n    type: string\n',
            '',
        );
        expect(
            merge(stored, edit('    label: Browser\n', '    label: Agent\n'))
                .dimensions,
        ).toEqual([{ name: 'event', label: 'Event name', type: 'string' }]);
    });

    it('returns the saved text unchanged when the edit changes nothing in it', () => {
        const stored = `# kept\n${edit('label: Events\ndim', 'label: Mine\ndim')}`;
        expect(
            mergeLiveModelYaml({
                stored,
                before: generated,
                after: edit('label: Events\ndim', 'label: Mine\ndim'),
            }),
        ).toBe(stored);
    });
});
