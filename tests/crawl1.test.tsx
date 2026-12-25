// @vitest-environment jsdom
import './domsetup';
import { cleanup } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { crawl } from './crawl';
afterEach(cleanup);
it('every control does something, part 1 of 4', async () => { const r = await crawl(0, 4); expect(r.dead).toEqual([]); expect(r.left).toEqual([]); expect(r.named).toEqual([]); expect(r.pressed).toBeGreaterThan(40); }, 110000);
