// Into a match, or into a private room, through the menus: one place for every script that needs a table.
// (WITH_V2=1 in the environment puts `?v2` into the address, which means nothing any more: the checks have to pass both ways.)
// The account is made over the API, so that only the two screens on the way (start, the request form) are gone through.

/** @param {import('playwright').Page} page */
export async function enter(page, { url, touch = false, lang = '', mode = 0, level = 1, room = false, code = '', wear = '', people = false, onHome, onAccount, onQueue }) {
  const name = 'v2' + Math.random().toString(36).slice(2, 9);
  if (lang) await page.addInitScript((value) => localStorage.setItem('ol_lang', value), lang);
  const asked = [process.env.WITH_V2 && 'v2', touch && 'touch', wear && `wear=${wear}`].filter(Boolean);
  const address = `${url}/${asked.length ? `?${asked.join('&')}` : ''}`;
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  // (the account has a language of its own, and it wins over the page's)
  await page.evaluate(async ([username, speaks]) => {
    const response = await fetch('/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: `pw_${username}_A1`, lang: speaks }) });
    const { token } = await response.json();
    if (!token) throw new Error(`no account: ${response.status}`);
    localStorage.setItem('ol_token', token);
    localStorage.setItem('ol_comic_intro_seen', '1');
  }, [name, lang || 'zh']);
  // (what the account should own or wear before the page reads it)
  await onAccount?.(name);
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  await page.locator('.mn-home .mn-main').waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForTimeout(1500);
  await onHome?.();
  await page.locator('.mn-home .mn-main').click();
  const form = page.locator('.mn-request');
  // (0 classic, 1 devil, 2 chaos, 3 dice, 4 items)
  await form.locator('.mn-modes button').nth(mode).click({ timeout: 10000 });
  // (company: 0 people, 1 AI, 2 friends)
  await form.locator('.mn-choice').first().locator('button').nth(room || code ? 2 : people ? 0 : 1).click({ timeout: 10000 });
  if (code) await form.locator('.mn-field--code input').fill(code);
  if (!room && !code && !people) await form.locator('.mn-choice').nth(1).locator('button').nth(level).click({ timeout: 10000 });
  await onQueue?.('form');
  await form.locator('footer .mn-main').click({ timeout: 10000 });
  await onQueue?.('queued');
  return name;
}
