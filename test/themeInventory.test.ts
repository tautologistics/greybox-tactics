// SPDX-License-Identifier: Apache-2.0
// The theme inventory (docs/theme-inventory.md) is generated: it must match what
// tools/theme-inventory.ts writes from today's content and rules book.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INVENTORY_DOC, inventoryMarkdown } from '../tools/theme-inventory.ts';

describe('theme inventory', () => {
  it('is up to date (run node tools/theme-inventory.ts)', async () => {
    expect(readFileSync(INVENTORY_DOC, 'utf8')).toBe(await inventoryMarkdown());
  });
});
