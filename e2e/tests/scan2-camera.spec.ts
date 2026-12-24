import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect, type Browser } from '@playwright/test';
import { BASE_URL, OWNER_PASSWORD, signIn } from './support/pos';
import { groceryShop } from './support/grocery';

// SCAN2 (24 Dec 2026): barcodes read with the camera. The browser gets a film instead of a camera: a pack of salt, an empty
// table, a pack of butter, an empty table, and again.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const SETS = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const flip = (bits: string) => [...bits].map((b) => (b === '1' ? '0' : '1')).join('');
const turn = (bits: string) => [...bits].reverse().join('');
function bars(code: string) {
  const set = SETS[Number(code[0])];
  const left = [...code.slice(1, 7)].map((d, at) => (set[at] === 'L' ? L[Number(d)] : turn(flip(L[Number(d)])))).join('');
  const right = [...code.slice(7)].map((d) => flip(L[Number(d)])).join('');
  return `101${left}01010${right}101`;
}
function picture(code: string | null) {
  const [width, height] = [640, 480];
  const light = Buffer.alloc(width * height, 225);
  if (code) {
    const marks = bars(code);
    const from = Math.round((width - marks.length * 4) / 2);
    for (let y = 130; y < 350; y += 1) {
      for (let at = 0; at < marks.length; at += 1) if (marks[at] === '1') light.fill(20, y * width + from + at * 4, y * width + from + at * 4 + 4);
    }
  }
  return Buffer.concat([Buffer.from('FRAME\n'), light, Buffer.alloc((width * height) / 2, 128)]);
}
const film = path.join(os.tmpdir(), `scan2-${process.pid}.y4m`);
const times = (n: number, frame: Buffer) => Array<Buffer>(n).fill(frame);
fs.writeFileSync(film, Buffer.concat([
  Buffer.from('YUV4MPEG2 W640 H480 F10:1 Ip A1:1 C420jpeg\n'),
  ...times(25, picture('8901000000019')), ...times(16, picture(null)), ...times(25, picture('8901000000026')), ...times(16, picture(null)),
]));
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${film}`] } });
test.afterAll(() => { fs.rmSync(film, { force: true }); });

const phone = async (browser: Browser) => (await browser.newContext({ baseURL: BASE_URL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['camera'] })).newPage();

test('SCAN2 on a phone the camera puts two packs on the bill, each once while it is held there', async ({ browser }) => {
  test.setTimeout(90_000);
  const shop = await groceryShop('Camera Shop');
  const page = await phone(browser);
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/billing');
  await page.getByRole('button', { name: 'Scan with the camera' }).click();
  const camera = page.getByRole('dialog', { name: 'Scan with the camera' });
  await expect(camera.getByText('Hold the barcode on the yellow line', { exact: false })).toBeVisible({ timeout: 15_000 });
  const note = camera.getByTestId('camera-scan-note');
  await expect(note).toContainText('1 on the bill', { timeout: 15_000 });
  const first = await note.textContent();
  await expect(note).not.toHaveText(first!, { timeout: 15_000 });
  // The box behind the window has no cursor, so the phone's keyboard stays closed.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
  const box = (await camera.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await camera.getByRole('button', { name: 'Done' }).click();
  await expect(camera).toHaveCount(0);
  await expect(page.getByLabel(/^Quantity of /)).toHaveCount(2);
  // The amount and the remove button of a line are on the screen of the phone, not beside it.
  const remove = (await page.getByRole('button', { name: /^Remove / }).first().boundingBox())!;
  expect(remove.x + remove.width).toBeLessThanOrEqual(390);
  await expect(page.locator('.retail-lines td.fw-semibold').first()).toBeInViewport();
  await page.context().close();
});

test('SCAN2 stock take counts with the camera, and the product form takes a barcode from it', async ({ browser }) => {
  test.setTimeout(90_000);
  const shop = await groceryShop('Camera Count');
  const page = await phone(browser);
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  const form = page.getByRole('dialog', { name: 'Add product' });
  await form.getByTestId('retail-catalog-lookup').getByRole('button', { name: 'Scan with the camera' }).click();
  await expect(page.getByRole('dialog', { name: 'Scan with the camera' })).toHaveCount(0, { timeout: 15_000 });
  await expect(form.getByLabel('Barcodes')).toHaveValue(/^89010000000(19|26)$/);

  await page.goto('/retail/stock-take');
  await page.getByRole('button', { name: 'Start stock take' }).click();
  await page.getByRole('button', { name: 'Scan with the camera' }).click();
  await expect(page.getByTestId('camera-scan-note')).not.toBeEmpty({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('retail-take-last')).toBeVisible();
  await page.context().close();
});

test('SCAN2 negative: a blocked camera is explained and the counter goes on without it', async ({ browser }) => {
  const shop = await groceryShop('Camera Blocked');
  const page = await phone(browser);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/billing');
  await page.getByRole('button', { name: 'Scan with the camera' }).click();
  await expect(page.getByRole('alert')).toContainText('The camera is blocked.');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByLabel('Scan barcode or type code or name').fill('8901000000019');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(/^Quantity of /)).toHaveCount(1);
  await page.context().close();
});

test('SCAN2 on a computer the scanner page tests the camera; the counter has no camera button there', async ({ browser }) => {
  const shop = await groceryShop('Camera Desk');
  const page = await (await browser.newContext({ baseURL: BASE_URL, permissions: ['camera'] })).newPage();
  await signIn(page, shop.email, OWNER_PASSWORD);
  await page.goto('/retail/scanner');
  await page.getByRole('button', { name: 'Scan with the camera' }).click();
  await expect(page.getByTestId('scanner-result')).toContainText('The camera reads barcodes', { timeout: 15_000 });
  await page.goto('/retail/billing');
  await expect(page.getByLabel('Scan barcode or type code or name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scan with the camera' })).toHaveCount(0);
  await page.context().close();
});
