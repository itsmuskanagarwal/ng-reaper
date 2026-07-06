import { legacyHelper } from './legacy-helper';

describe('legacyHelper', () => {
  it('works', () => {
    expect(legacyHelper()).toBe('only a spec still calls me');
  });
});
