const chatTimeout = 7500;

export async function newChatPage(browser, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(chatTimeout);
  const issues = [];
  page.on('pageerror', error => {
    issues.push(error.message);
    console.error(error.stack);
  });
  return {page, issues};
}

// Install the route before triggering the action. Playwright's page timeout
// does not cover a plain promise waiting for an intercepted request.
export async function holdChatRoute(page, action, trigger, timeout = chatTimeout) {
  const pattern = '**/_agent-experiment/' + action;
  const held = Promise.withResolvers();
  const capture = route => held.resolve(route);
  // Let times: 1 remove a matched handler. Explicitly unrouting a held
  // request can send it to the server before the caller uses route.fetch().
  await page.route(pattern, capture, {times: 1});
  let timer;
  try {
    await trigger();
    timer = setTimeout(() => held.reject(Error('No chat request for ' + action + ' within ' + timeout + ' ms')), timeout);
    return await held.promise;
  } catch (error) {
    await page.unroute(pattern, capture);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
