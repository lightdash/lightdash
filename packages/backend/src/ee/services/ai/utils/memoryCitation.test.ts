import { describe, expect, it } from 'vitest';
import { stripMemoryCitations } from './memoryCitation';

describe('memory citations', () => {
    it('strips marker tags from prose and code fences', () => {
        expect(
            stripMemoryCitations(
                'Before <ld-mem-cite id="first"></ld-mem-cite> ```html\n<ld-mem-cite id="example" />\n``` after',
            ),
        ).toBe('Before  ```html\n\n``` after');
    });
});
