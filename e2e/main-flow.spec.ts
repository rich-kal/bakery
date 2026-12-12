import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  API_URL,
  ORDER_NOW,
  OWNER_EMAIL,
  ownerPassword,
  PICKUP_DATE,
  PICKUP_NOW,
  STAFF_EMAIL,
  staffPassword,
} from './support/e2e-env';

/**
 * Hlavní tok z dema: zákazník objedná → objeví se ve výrobě → výdej odškrtne.
 *
 * Testy běží záměrně po sobě (serial) nad jednou objednávkou: je to jeden obchodní tok
 * a hodiny API jsou stav celého procesu (test 3 je posouvá na den vyzvednutí), takže
 * paralelní běh by si čas přepisoval. `beforeAll` vrátí hodiny na výchozí čas a změří
 * výchozí plán, takže blok jde spustit opakovaně proti běžícímu API i bez nového seedu.
 */
test.describe.configure({ mode: 'serial' });

const MOBILE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true };

/** Objednávka zákazníka: rohlíky (bez limitu) do plánu výroby, koláče (denní limit 40) pro kapacitu. */
const ROLLS = { name: 'Rohlík', quantity: 3 };
const LIMITED = { name: 'Koláč tvarohový', quantity: 2 };
const CUSTOMER = { name: 'Eva Testovací', phone: '777 123 456' };

let rollsBefore: PlanRow;
let code: string;

test.beforeAll(async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: API_URL });
  try {
    await setApiClock(api, ORDER_NOW);
    await login(api, OWNER_EMAIL, ownerPassword());
    rollsBefore = await planRow(api, ROLLS.name);
  } finally {
    await api.dispose();
  }
});

test.describe('Test 1: zákazník na mobilu', () => {
  test.use(MOBILE);

  test('objedná na zítřek a dostane kód rezervace', async ({ page }) => {
    await page.clock.setFixedTime(new Date(ORDER_NOW));
    await page.goto('/');

    // Předvybraný je zítřek (středa 6. 3.), ne dnešek: dnes už se objednat nedá.
    const tomorrow = page.getByRole('radio', { name: /^Zítra/ });
    await expect(tomorrow).toBeChecked();
    await expect(tomorrow).toHaveAccessibleName('Zítra středa 6. 3.');

    await page.locator('label', { hasText: '9:00–12:00' }).click();

    const limited = page.locator(`li[data-product="${LIMITED.name}"]`);
    const remainingBefore = await remaining(limited);
    expect(remainingBefore).toBeGreaterThanOrEqual(LIMITED.quantity);

    await addPieces(page, ROLLS.name, ROLLS.quantity);
    await addPieces(page, LIMITED.name, LIMITED.quantity);

    await page.getByRole('textbox', { name: 'Jméno a příjmení' }).fill(CUSTOMER.name);
    await page.getByRole('textbox', { name: 'Telefon' }).fill(CUSTOMER.phone);
    await page.getByRole('checkbox', { name: /Souhlasím/ }).check();
    await page.getByRole('button', { name: 'Rezervovat' }).click();

    await expect(page.getByRole('heading', { name: 'Rezervace je hotová' })).toBeVisible();
    code = (await page.getByTestId('order-code').textContent())?.trim() ?? '';
    // Pravidlo 6: 4 znaky bez zaměnitelných (0/O, 1/I).
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}$/);
    await expect(page.getByText(`${ROLLS.quantity}× ${ROLLS.name}`)).toBeVisible();

    // Pravidlo 2: objednané kusy se odečetly z denního limitu.
    await page.getByRole('button', { name: 'Objednat znovu' }).click();
    await expect(limited.getByTestId('remaining')).toHaveText(`zbývá ${remainingBefore - LIMITED.quantity} ks`);
  });
});

test.describe('Test 2: majitel na tabletu', () => {
  test.use(TABLET);

  test('v plánu výroby na zítřek vidí objednané kusy', async ({ page }) => {
    test.skip(!code, 'Bez objednávky z testu 1 není co hledat.');
    await page.clock.setFixedTime(new Date(ORDER_NOW));
    await page.goto('/admin/vyroba');
    await signIn(page, OWNER_EMAIL, ownerPassword());

    await expect(page.getByRole('heading', { name: /Plán výroby/ })).toContainText('středa 6. 3. 2030');
    // Před uzávěrkou plán ještě není uzamčený.
    await expect(page.getByTestId('open-note')).toBeVisible();

    const row = page.getByTestId('plan-table').locator('tbody tr', {
      has: page.getByRole('rowheader', { name: ROLLS.name, exact: true }),
    });
    // Pravidlo 5: objednáno (NEW + PICKED_UP) se zvýšilo o objednávku z testu 1, napéct s ním.
    await expect(row.locator('[data-col="ordered"]')).toHaveText(String(rollsBefore.ordered + ROLLS.quantity));
    // Napéct = objednáno + max(rezervaKs, ceil(objednáno × rezervaPct)), rezerva z nastavení výrobku.
    const ordered = rollsBefore.ordered + ROLLS.quantity;
    const toBake = ordered + Math.max(rollsBefore.bufferPcs, Math.ceil(ordered * rollsBefore.bufferPct));
    expect(toBake).toBeGreaterThan(rollsBefore.toBake);
    await expect(row.locator('[data-col="to-bake"] span').first()).toHaveText(String(toBake));
  });
});

test.describe('Test 3: prodavačka na tabletu v den vyzvednutí', () => {
  test.use(TABLET);

  test('najde objednávku podle kódu a označí ji Vyzvednuto', async ({ page, playwright }) => {
    test.skip(!code, 'Bez objednávky z testu 1 není co vydat.');
    // Posun na den vyzvednutí: API i prohlížeč mají stejné „teď“.
    const api = await playwright.request.newContext({ baseURL: API_URL });
    await setApiClock(api, PICKUP_NOW);
    await api.dispose();
    await page.clock.setFixedTime(new Date(PICKUP_NOW));

    await page.goto('/admin/vydej');
    await signIn(page, STAFF_EMAIL, staffPassword());

    await expect(page.getByRole('heading', { name: /Výdej/ })).toContainText('dnes, středa 6. 3. 2030');
    await page.getByTestId('pickup-search').fill(code);

    const order = page.locator(`article[data-order="${code}"]`);
    await expect(order).toHaveCount(1);
    await expect(order).toContainText(CUSTOMER.name);
    await expect(order.getByTestId('order-status')).toHaveText(/Čeká/);

    await order.getByRole('button', { name: `Vyzvednuto: ${code}, ${CUSTOMER.name}` }).click();
    await expect(order).toHaveAttribute('data-status', 'PICKED_UP');
    await expect(order.getByTestId('order-status')).toContainText('Vyzvednuto v 10:00');

    // Stav je uložený na serveru, ne jen v prohlížeči (pravidlo 4: NEW → PICKED_UP).
    await page.reload();
    await page.getByTestId('pickup-search').fill(code);
    await expect(page.locator(`article[data-order="${code}"]`)).toHaveAttribute('data-status', 'PICKED_UP');
  });
});

async function setApiClock(api: APIRequestContext, now: string): Promise<void> {
  const res = await api.put('/api/test/clock', { data: { now } });
  expect(res.ok(), `PUT /api/test/clock: ${res.status()} (běží API s TEST_CLOCK_NOW?)`).toBe(true);
}

async function login(api: APIRequestContext, email: string, password: string): Promise<void> {
  const res = await api.post('/api/auth/login', { data: { email, password } });
  expect(res.ok(), `Přihlášení ${email}: ${res.status()}`).toBe(true);
}

interface PlanRow {
  ordered: number;
  toBake: number;
  bufferPcs: number;
  bufferPct: number;
}

/** Řádek plánu výroby na den vyzvednutí z API (výchozí stav před objednávkou). */
async function planRow(api: APIRequestContext, name: string): Promise<PlanRow> {
  const res = await api.get(`/api/production?date=${PICKUP_DATE}`);
  expect(res.ok(), `GET /api/production: ${res.status()}`).toBe(true);
  const plan = (await res.json()) as { products: (PlanRow & { name: string })[] };
  const row = plan.products.find((p) => p.name === name);
  if (!row) throw new Error(`V plánu na ${PICKUP_DATE} chybí ${name}.`);
  return { ordered: row.ordered, toBake: row.toBake, bufferPcs: row.bufferPcs, bufferPct: row.bufferPct };
}

/** Přihlášení přes formulář; guard sem přesměruje z chráněné stránky a po přihlášení vrátí zpět. */
async function signIn(page: Page, email: string, password: string): Promise<void> {
  await expect(page).toHaveURL(/\/admin\/prihlaseni/);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill(password);
  await page.getByRole('button', { name: 'Přihlásit' }).click();
  await expect(page).not.toHaveURL(/\/admin\/prihlaseni/);
}

async function addPieces(page: Page, product: string, quantity: number): Promise<void> {
  const plus = page.getByRole('button', { name: `Přidat: ${product}` });
  for (let i = 0; i < quantity; i++) await plus.click();
  await expect(page.locator(`li[data-product="${product}"]`)).toContainText(`${product}: ${quantity}`);
}

async function remaining(product: ReturnType<Page['locator']>): Promise<number> {
  const label = product.getByTestId('remaining');
  await expect(label).toHaveText(/zbývá \d+ ks/); // čeká na načtení nabídky
  const text = (await label.textContent()) ?? '';
  const match = /zbývá (\d+) ks/.exec(text);
  if (!match) throw new Error(`Neznámý text zbývajících kusů: ${text}`);
  return Number(match[1]);
}
