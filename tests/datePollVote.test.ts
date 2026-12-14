import test from 'node:test';
import assert from 'node:assert/strict';
import { datePollVoteSchema } from '../src/api/schemas.ts';

test('Terminabstimmungen akzeptieren Ja und Nein', () => {
  const input = { votes: [
    { option_id: 1, vote_status: 'yes' },
    { option_id: 2, vote_status: 'no' },
  ] };
  assert.deepEqual(datePollVoteSchema.parse(input), input);
});

test('Terminabstimmungen lehnen Vielleicht auch in gemischten Stimmabgaben ab', () => {
  assert.equal(datePollVoteSchema.safeParse({ votes: [
    { option_id: 1, vote_status: 'yes' },
    { option_id: 2, vote_status: 'maybe' },
  ] }).success, false);
});
