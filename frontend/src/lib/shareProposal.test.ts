import { describe, expect, it } from 'vitest';
import { proposalChanges } from './shareProposal';

describe('proposalChanges', () => {
  it('nothing changes when the proposed value is equal or missing', () => {
    expect(proposalChanges({}, 'a', 'b')).toEqual({ titleChanged: false, textChanged: false, delta: '+0' });
    expect(proposalChanges({ title: 'a', textContent: 'b' }, 'a', 'b').textChanged).toBe(false);
  });
  it('flags title and text, with a signed difference', () => {
    expect(proposalChanges({ title: 'x', textContent: 'abc' }, 'a', 'a')).toEqual({
      titleChanged: true,
      textChanged: true,
      delta: '+2',
    });
    expect(proposalChanges({ textContent: '' }, 'a', 'abc').delta).toBe('-3');
  });
});
