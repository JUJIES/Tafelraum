import {once} from 'node:events';
import {mkdir, mkdtemp, realpath, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {prepareAgentKit} from '../../../scripts/prepare-agent-kit.mjs';
import {createDesktopServer} from '../../../prototypes/surface-shell-a-b/desktop-server.mjs';
import {openLabTeacher} from '../canvas-browser.mjs';
import {connectLessons} from '../lesson.mjs';

export function fixtureCleanup(t, root) {
  // Node runs after hooks in registration order. Release dependants before their archive.
  const tasks = [() => rm(root, {recursive: true, force: true})];
  t.after(async () => {
    const errors = [];
    for (const task of tasks.reverse()) {
      try { await task(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Lesson fixture cleanup failed');
  });
  return task => tasks.push(task);
}

export async function closeServer(server) {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

export async function lessonFixture(t, {webSource = 'prototypes/surface-shell-a-b/dist',
  prefix = 'tafelraum-material-results-test-', archiveName = 'archive', webName = 'dist'} = {}) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  const cleanup = fixtureCleanup(t, folder);
  const archive = join(folder, archiveName);
  const workspace = join(folder, 'workspace');
  const webRoot = join(folder, webName);
  await mkdir(workspace);
  await symlink(resolve(webSource), webRoot, 'dir');
  await prepareAgentKit(resolve('.'), join(folder, 'agent-kit'));
  const desktop = await createDesktopServer({archiveRoot: archive, webRoot});
  cleanup(() => closeServer(desktop));
  const origin = 'http://127.0.0.1:' + desktop.address().port;
  const lessons = await connectLessons({origin, archive, workspace, navigation: true, synthetic: true});
  const lab = await openLabTeacher(origin);
  cleanup(() => lab.close());
  return {cleanup, folder, archive, workspace, lessons, origin, destination: lessons.seed.targetID, page: lab.page};
}
