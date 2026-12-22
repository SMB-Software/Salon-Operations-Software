import { describe, expect, it } from 'vitest';
import { toRules } from './segments-panel';

const empty = {
  branchIds: [],
  lastVisitOlderThanDays: '',
  lastVisitWithinDays: '',
  neverVisited: false,
  minVisits: '',
  minSpend: '',
  genders: [],
  birthdayMonth: '',
  createdWithinDays: '',
  membership: '' as const,
};

describe('segment rule form', () => {
  it('turns an empty form into "every client"', () => {
    expect(toRules(empty)).toEqual({});
  });

  it('keeps only the conditions that are set, as numbers', () => {
    expect(
      toRules({
        ...empty,
        lastVisitOlderThanDays: ' 60 ',
        minSpend: '5000',
        genders: ['FEMALE'],
        birthdayMonth: '12',
        membership: 'no',
      }),
    ).toEqual({
      lastVisitOlderThanDays: 60,
      minSpend: '5000',
      genders: ['FEMALE'],
      birthdayMonth: 12,
      hasActiveMembership: false,
    });
  });

  it('ignores text that is not a whole number', () => {
    expect(toRules({ ...empty, minVisits: '2.5', createdWithinDays: 'abc' })).toEqual({});
  });
});
