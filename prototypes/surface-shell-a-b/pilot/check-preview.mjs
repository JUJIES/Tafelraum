// Keep the reference checks scoped to this tutorial as the picker grows.
export const previewUrl = 'http://127.0.0.1:' + Number(process.env.PILOT_PORT ?? 51985) + '/';
export const chooseMaterials = (page) => page.getByRole('button', { name: /Materialien platzieren/ }).click();

export async function waitForReplacement(page, previous) {
  await page.waitForFunction((old) => {
    const next = document.querySelector('.lesson-dialog.running iframe:not([inert])');
    return next && next.getAttribute('src') !== old;
  }, previous);
}
