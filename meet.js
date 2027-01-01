// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026-2027 NELVIS ASSURANCES ET CRÉDIT
// Google Meet, used like an ordinary guest: visible name, request to join, the host decides.
// The page is opened in English (hl=en) so that the texts below match. When Meet changes its texts, fix them here.
'use strict';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stopped = (state, message) => Object.assign(new Error(message), { state });
const TEXT = {
  denied: /denied your request|You can[’']t join this call because|Your request to join was denied/i,
  blocked: /You can[’']t join this (?:video )?call|You can[’']t join this meeting/i,
  ignored: /No one responded to your request|didn[’']t respond to your request/i,
  invalid: /Check your meeting code|invalid video call name|This meeting code|meeting hasn[’']t started|isn[’']t valid/i,
  waiting: /Asking to (?:be let in|join)|let you in (?:soon|when)|Please wait until a meeting host|You[’']ll join the call when/i,
  ended: /You[’']ve been removed from the meeting|You left the meeting|You[’']ve left the (?:meeting|call)|The (?:call|meeting) (?:has )?ended|Return to home screen/i,
  alone: /You[’']re the only one here|No one else is here|Waiting for others/i,
};
const textOf = page => page.evaluate(() => document.body?.innerText || '').catch(() => '');
const button = (page, name) => page.getByRole('button', { name }).first();
const visible = locator => locator.isVisible().catch(() => false);
const clickIfVisible = async locator => { if (await visible(locator)) await locator.click({ timeout: 3000 }).catch(() => {}); };
const inside = async page => !TEXT.waiting.test(await textOf(page)) && await visible(button(page, /^Leave call/i))
  && await visible(button(page, /^(?:Chat with everyone|People|Show everyone|Meeting details)/i));

async function join(page, { url, name, waitingRoom, isStopped, onWaiting }) {
  const address = new URL(url);
  address.searchParams.set('hl', 'en');
  await page.goto(address.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  let asked = false, deadline = Date.now() + 90000;
  while (!isStopped()) {
    const text = await textOf(page);
    if (TEXT.denied.test(text)) throw stopped('denied', 'The host refused the participant.');
    if (TEXT.blocked.test(text)) throw stopped('blocked', 'Google Meet refused the participant. Check that everyone may ask to join.');
    if (TEXT.ignored.test(text)) throw stopped('denied', 'Nobody let the participant in.');
    if (TEXT.invalid.test(text)) throw stopped('error', 'This Meet link is not valid, or not valid any more.');
    if (await inside(page)) return;
    if (!asked) {
      for (const name of [/^Reject all/i, /^Got it/i, /^Continue without camera/i, /^Dismiss/i]) await clickIfVisible(button(page, name));
      const field = page.getByRole('textbox', { name: /your name/i }).first();
      if (await visible(field) && await field.inputValue() !== name) await field.fill(name);
      await clickIfVisible(button(page, /^Turn off camera/i));
      const ask = button(page, /^(?:Ask to join|Join now|Join anyway)/i);
      if (await visible(ask) && await ask.isEnabled()) { await ask.click(); asked = true; deadline = Date.now() + waitingRoom * 1000; onWaiting(); }
    }
    if (Date.now() > deadline) throw asked ? stopped('denied', 'Nobody let the participant in.') : stopped('error', 'The Meet entry page was not recognised.');
    await sleep(1500);
  }
  throw stopped('done', 'Stopped on request.');
}

/** Writes in the meeting chat. Returns true only if the text is really displayed there. */
async function say(page, message) {
  for (const name of [/^Got it/i, /^Dismiss/i]) await clickIfVisible(button(page, name));
  await button(page, /^Chat with everyone/i).click({ timeout: 8000 });
  const box = page.locator('textarea').first();
  await box.waitFor({ state: 'visible', timeout: 8000 });
  if (!await box.isEnabled()) return false;
  const parts = message.match(/[\s\S]{1,480}/g); // Meet refuses messages above 500 characters
  for (const part of parts) {
    await box.fill(part);
    await button(page, /^Send a message/i).click({ timeout: 5000 });
    await sleep(600);
    if (await box.inputValue()) return false;
  }
  const shown = (await textOf(page)).includes(parts[0].split('\n')[0].trim().slice(0, 40));
  await button(page, /^Close/i).click({ timeout: 2000 }).catch(() => {});
  return shown;
}

async function look(page) {
  if (page.isClosed()) return { ended: 'The meeting page closed.' };
  const text = await textOf(page);
  if (TEXT.ended.test(text)) return { ended: /removed/i.test(text) ? 'The host removed the participant.' : 'The meeting ended.' };
  const people = await page.evaluate(() => new Set([...document.querySelectorAll('[data-participant-id]')].map(e => e.dataset.participantId)).size).catch(() => 0);
  return { alone: TEXT.alone.test(text) || people === 1 };
}

const leave = page => button(page, /^Leave call/i).click({ timeout: 4000 });
module.exports = { join, say, look, leave };
