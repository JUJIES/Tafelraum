import {spawn} from 'node:child_process';
import {join} from 'node:path';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const skills = [
  'tafelraum-unterricht-organisieren', 'tafelraum-unterrichtsmaterial',
  'tafelraum-interactive-html', 'tafelraum-canvas-vorbereiten',
];

// Only the original offline rehearsal supplies a fixed worksheet tool.
async function worksheetFixture(kit) {
  const instructions = (await Promise.all([
    join(kit.root, 'README.md'), ...skills.map(name => join(kit.root, '.agents/skills', name, 'SKILL.md')),
  ].map(file => readFile(file, 'utf8')))).join('\n\n');
  const tools = [{
    name: 'prepare_worksheet',
    description: 'Validate, archive and place the synthetic library worksheet, or create its additive revision.',
    inputSchema: {type: 'object', properties: {revision: {type: 'boolean'}}, required: ['revision'], additionalProperties: false},
  }];
  return {
    tools, instructions: 'Tafelraum Agent Kit:\n' + instructions,
    accepts: params => params.tool === tools[0].name && typeof params.arguments?.revision === 'boolean',
    author(place) {
      let applied;
      return {
        async call(_tool, args, signal) {
          applied = await place(args.revision, signal);
          return [{type: 'inputText', text: 'Archiv und Canvas bestätigt. Frühere Stunde: ' + applied.earlier.lesson}];
        },
        evidence: () => ({applied}),
        close() {},
      };
    },
  };
}

// Only synthetic tests use a local Responses peer. No credentials or external endpoints.
export async function openTestProvider({binary, home, workspace, shellPath, mediaDir, navigation, kit,
  modelEndpoint = 'http://127.0.0.1:0', initializeServer, authoring, lessonPermissions}) {
  const url = new URL(modelEndpoint);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.search || url.hash) {
    throw Error('Ungültige Testadresse.');
  }
  const fixture = authoring ? undefined : await worksheetFixture(kit);
  const configFile = join(home, '.config-' + randomUUID());
  await writeFile(configFile, [
    'shell_environment_policy.inherit = "none"',
    'shell_environment_policy.set.PATH = ' + JSON.stringify(shellPath),
    'shell_environment_policy.set.HOME = ' + JSON.stringify(workspace),
    'shell_environment_policy.set.TMPDIR = ' + JSON.stringify(workspace),
    // zsh uses TMPPREFIX, independently of TMPDIR, for here documents.
    'shell_environment_policy.set.TMPPREFIX = ' + JSON.stringify(join(workspace, '.zsh')),
    'default_permissions = ' + JSON.stringify(lessonPermissions),
    '[permissions.' + lessonPermissions + '.filesystem]',
    '":minimal" = "read"',
    '":slash_tmp" = "none"',
    JSON.stringify(process.execPath) + ' = "read"',
    ...(mediaDir ? ['ffmpeg', 'ffprobe'].map(name => JSON.stringify(join(mediaDir, name)) + ' = "read"') : []),
    '"/System/Library/OpenSSL/openssl.cnf" = "read"',
    JSON.stringify(workspace) + (navigation ? ' = "write"' : ' = "read"'),
    JSON.stringify(kit.root) + ' = "read"',
    '[permissions.' + lessonPermissions + '.network]',
    'enabled = false',
  ].join('\n') + '\n', {mode: 0o600, flag: 'wx'});
  await rename(configFile, join(home, 'config.toml'));
  const provider = 'tafelraum_fixture';
  const config = (key, value) => ['-c', 'model_providers.' + provider + '.' + key + '=' + JSON.stringify(value)];
  const child = spawn(binary, [
    'app-server', '--listen', 'stdio://',
    '-c', 'model_provider=' + JSON.stringify(provider),
    ...config('name', 'Tafelraum Fixture'),
    ...config('base_url', modelEndpoint),
    ...config('wire_api', 'responses'),
    // A streamed tool call can already have run when SSE disconnects.
    // Replaying that stream can issue the same product operation with a new call ID.
    ...config('stream_max_retries', 0),
    '-c', 'features.shell_tool=' + navigation,
    '-c', 'agents.enabled=false',
    '-c', 'features.plugins=false',
    '-c', 'web_search="disabled"',
  ], {
    cwd: workspace,
    detached: navigation,
    env: {
      HOME: home, CODEX_HOME: home, PATH: '/usr/bin:/bin', TMPDIR: workspace,
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const rpc = await initializeServer(child, navigation);
  return {rpc, provider, fixture};
}
