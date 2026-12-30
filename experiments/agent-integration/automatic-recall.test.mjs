import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {eligibleCheckpoint, eligibleRecall, selectAutomaticRecall} from './automatic-recall.mjs';

const recipient = 'verified-account';
const access = {collection: false, scope: 'lesson', restrictToLesson: true};
const file = 'f'.repeat(64);

function completed(question, overrides = {}) {
  const {dependencies, ...fields} = overrides;
  return {recipient, turnId: randomUUID(), status: 'completed', destination: 'lesson', question, answer: 'Antwort',
    dependencies: {shareable: true, collection: false, contexts: [], materials: [], conversations: [], ...dependencies},
    ...fields};
}

test('automatic recall skips incomplete and ineligible provenance', () => {
  const excluded = [
    {turnId: undefined}, {status: 'running'}, {status: 'interrupted'},
    {interrupted: true}, {answer: ' '}, {attachments: ['synthetisch.txt']},
    {dependencies: {shareable: false}}, {dependencies: {collection: true}},
    {dependencies: {contexts: [['another', [file]]]}}, {dependencies: {conversations: [randomUUID()]}},
    {dependencies: {materials: [['lesson', {archivePath: 'lesson', paths: ['a'], revocations: [['a', file]]}]]}},
    {dependencies: {materials: [['lesson', {archivePath: 'lesson', paths: ['a'], revocations: [['another', randomUUID()]]}]]}},
  ];
  for (const fields of excluded) assert.equal(eligibleRecall(completed('Frage', fields), access), false, JSON.stringify(fields));
  assert.equal(eligibleRecall(completed('Frage', {recipient: 'other', destination: 'another',
    dependencies: {contexts: [['another', []]]}}), access), true);
  assert.equal(eligibleRecall(completed('Frage', {attachments: ['synthetisch.txt'],
    dependencies: {contexts: [['lesson', [file]]]}}), access), true);
  assert.equal(eligibleRecall(completed('Frage', {attachments: ['synthetisch.txt'],
    dependencies: {chatAttachments: true}}), access), true);
  assert.equal(eligibleRecall(completed('Frage', {destination: 'another', dependencies: {collection: true}}),
    {...access, collection: true}), true);
});

test('one stale source does not exhaust recall, including after archive and restoration', async () => {
  const messages = [completed('V1'), completed('Alt'), ...[1, 2, 3, 4].map(number => completed(String(number))),
    completed('Veraltet', {dependencies: {contexts: [['lesson', [file]]]}})];
  const conversation = {status: 'archived', messages, legacyMessageCount: 1};
  const verify = async ({contexts}) => contexts.length === 0;
  assert.deepEqual((await selectAutomaticRecall(conversation, access, verify)).map(item => item.question), ['Alt', '1', '2', '3', '4']);
  assert.deepEqual(await selectAutomaticRecall({...conversation, status: 'trash'}, access, verify), []);
  const restored = {...conversation, status: 'active', messages: [messages[0], messages[1], messages.at(-1)]};
  assert.deepEqual((await selectAutomaticRecall(restored, access, verify)).map(item => item.question), ['Alt']);
});

test('recall respects the encoded text budget without truncating answers', async () => {
  const long = completed('Lang', {answer: 'x'.repeat(131060)});
  const oversized = completed('Zu lang', {answer: 'x'.repeat(131072)});
  const result = await selectAutomaticRecall({status: 'active', messages: [completed('Kurz'), long, oversized]}, access, async () => true);
  assert.deepEqual(result.map(({question, answer}) => [question, answer.length]), [['Lang', 131060]]);
});

test('recall keeps accepted corrections inside the same source and size limits', async () => {
  const steering = ['accepted', 'pending', 'uncertain'].map(status => ({id: randomUUID(), status, text: status}));
  const message = completed('Auftrag', {steering});
  const recall = () => selectAutomaticRecall({status: 'active', messages: [message]}, access, async () => true);
  const [entry] = await recall();
  assert.match(entry.question, /accepted/);
  assert.doesNotMatch(entry.question, /pending|uncertain/);
  assert.equal(message.question, 'Auftrag');
  message.question = 'a'.repeat(131072);
  assert.deepEqual(await recall(), []);
  message.question = 'Auftrag';
  message.recipient = 'other';
  assert.equal((await recall()).length, 1);
});

test('only verified trailing interruptions supply original teacher text, never partial replies', async () => {
  const stop = question => completed(question, {status: 'interrupted', interrupted: true,
    answer: 'Unconfirmed output', steering: [{status: 'accepted', text: 'Later hint'}]});
  const first = stop('Change the map colours');
  const next = stop('Continue');
  assert.equal(eligibleRecall(first, {...access, recipient}), false);
  assert.equal(eligibleCheckpoint(first, {...access, recipient}), true);
  assert.equal(eligibleCheckpoint(first, {...access, recipient: 'other'}), false);
  assert.equal(eligibleCheckpoint({...first, dependencies: {...first.dependencies, collection: true}},
    {...access, recipient}), false);
  const recall = (messages, verify = async () => true) =>
    selectAutomaticRecall({status: 'active', messages}, {...access, recipient}, verify);
  assert.deepEqual(await recall([first, next]), [
    {question: first.question}, {question: next.question},
  ]);
  assert.deepEqual(await recall([first, next], async deps => deps !== next.dependencies), []);
  for (const fields of [{recipient: 'other'}, {dependencies: {...next.dependencies, shareable: false}},
    {question: 'x'.repeat(131072)}, {status: 'running'}]) {
    assert.deepEqual(await recall([first, {...next, ...fields}]), []);
  }
  const done = completed('New topic');
  assert.deepEqual((await recall([first, done])).map(item => item.question), [done.question]);
});
