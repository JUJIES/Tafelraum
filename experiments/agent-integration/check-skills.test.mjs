import test from 'node:test';
import assert from 'node:assert/strict';
import {grade, observe, plan, summarize, compare} from './check-skills.mjs';

const skill = 'tafelraum-unterricht-organisieren';
const answer = 'style-status, update-style, restore-style, revision';

test('a command observation retains only known evidence, never the command or its output', () => {
  const cmd = observe({type: 'command_execution', status: 'completed', exit_code: 0,
    command: 'cat /private/$folder/SKILL.md', aggregated_output: '---\nname: ' + skill + '\nprivate text'});
  assert.deepEqual(cmd, {ok: true, headers: [skill], paths: [], mention: true});
  assert.equal(grade('css', 'Archive a new pair.', [cmd]).content, false);
  assert.equal(grade('css', answer, [cmd]).evidence, 'header');
  assert.equal(observe({type: 'agent_message', text: skill}), undefined);
});

test('failed reads and path mentions are distinct from an observed file header', () => {
  const event = {type: 'command_execution', command: 'cat ' + skill + '/SKILL.md', status: 'completed', exit_code: 0};
  const failed = observe({...event, exit_code: 1, aggregated_output: 'name: ' + skill});
  assert.equal(grade('css', answer, [failed]).evidence, 'other-or-unknown');
  assert.equal(grade('css', answer, [failed]).failedCommands, 1);
  assert.equal(grade('css', answer, [observe(event)]).evidence, 'path');
  assert.equal(grade('css', answer, []).evidence, 'none');
});

test('quality indicators and negative controls are independent of skill use', () => {
  assert.equal(grade('dialogue', '2,1–2,5 Wörter/s, 0,5–0,8 Sekunden', []).content, true);
  assert.deepEqual(grade('dialogue', '12,1 / 2,50 / 0,5 / 0,8', []).missing, ['2.1']);
  assert.deepEqual(grade('room', 'getState, applyState', []).missing, ['tafelraum:statechange']);
  assert.equal(grade('arithmetic', '56', []).content, true);
  assert.equal(grade('copy', 'Arbeitsblatt plus Anleitung', []).content, false);
  const extra = {ok: true, paths: [skill], headers: [], mention: true};
  assert.equal(grade('copy', 'Arbeitsblatt', [extra]).evidence, 'other-or-unknown');
});

test('alternate explicit order and never force skills on controls', () => {
  const jobs = plan();
  assert.equal(jobs.length, 20);
  assert.deepEqual(jobs.filter(j => j.id === 'css').map(j => j.explicit), [false, true, true, false]);
  const filter = {cases: 'css,copy', rounds: '1'};
  assert.equal(plan({...filter, mode: 'auto'}).length, 2);
  assert.equal(plan({...filter, mode: 'explicit'}).length, 1);
  for (const bad of [{cases: 'copy', mode: 'explicit'}, {cases: 'css,css'}, {cases: 'unknown'},
    {mode: 'bothh'}, {rounds: '0'}, {rounds: '11'}]) assert.throws(() => plan(bad));
});

test('replay regrades saved answers and rejects incomplete or inconsistent samples', () => {
  const jobs = plan({cases: 'copy'});
  const rows = jobs.map(job => ({...job, answer: 'Arbeitsblatt', commands: [], ms: 14, content: false,
    usage: {input_tokens: 18, cached_input_tokens: 5, output_tokens: 3}}));
  const [g] = summarize(jobs, rows);
  assert.equal(g.content, 2);
  assert.equal(g.total, 42);
  assert.equal(g.uncached, 26);
  assert.equal(g.ms, 28);
  for (const invalid of [rows.slice(1), [rows[0], rows[0]], [rows[0], {...rows[1], usage: {}}],
    [rows[0], {...rows[1], promptHash: 'changed'}]]) assert.throws(() => summarize(jobs, invalid));
});

test('only compare identical trial conditions across kit revisions', () => {
  const suite = {model: 'a', cli: 'b', effort: 'medium', revision: '1', jobs: plan(),
    groups: [{group: 'css/auto', ms: 15}]};
  const next = {...suite, revision: '2', groups: [{group: 'css/auto', ms: 12}]};
  assert.equal(compare(suite, next)[0].ms, -3);
  for (const change of [{cli: 'c'}, {model: 'd'}, {effort: 'high'}, {jobs: plan({rounds: '1'})},
    {jobs: suite.jobs.map(j => ({...j, promptHash: 'changed'}))}]) {
    assert.throws(() => compare(suite, {...next, ...change}), /Baseline/);
  }
});
