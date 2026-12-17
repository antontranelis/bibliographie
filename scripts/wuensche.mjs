// Prüft Gedankenstrich, Papierkartei-Häkchen und Projektnotiz im Browser. Aufruf: node scripts/wuensche.mjs <url> [ausgabeordner]
import { chromium } from 'playwright-core'
import { daten, leere } from './einspielen.mjs'

const [url = 'http://localhost:4321/', aus] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN })
const ergebnisse = []
const pruefe = (name, ok, info = '') => ergebnisse.push({ name, ok, info })
const fehler = []

const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
page.on('pageerror', (e) => fehler.push(e.message))
await page.route('https://lobid.org/**', (r) => r.abort())
await page.route('https://services.dnb.de/**', (r) => r.abort())
await page.route('https://swisscovery.slsp.ch/**', (r) => r.abort())
await page.goto(url)
await leere(page)
const reiter = (name) => page.locator('.reiter button', { hasText: name })

try {
  await page.getByRole('button', { name: 'Beispielkarten laden' }).first().click()

  // Gedankenstrich auf der Rückseite, auch mitten im Text
  await reiter('Kartei').click()
  await page.locator('.kartei-karte', { hasText: 'Die Philosophie der Freiheit' }).dblclick()
  const rueckseite = page.getByLabel('Kommentar auf der Rückseite')
  await rueckseite.fill('')
  await rueckseite.pressSequentially('Erstausgabe -- selten')
  await rueckseite.press('Home')
  await rueckseite.pressSequentially('Notiz -- ')
  pruefe('Zwei Bindestriche werden ein Gedankenstrich, auch mitten im Text', (await rueckseite.inputValue()) === 'Notiz – Erstausgabe – selten', await rueckseite.inputValue())

  // Papierkartei-Häkchen und Filter in der Kartei
  await page.getByLabel('aus meiner Papierkartei übernommen').check()
  if (aus) await page.locator('.rueckseite').screenshot({ path: `${aus}/rueckseite.png` })
  const d = await daten(page)
  pruefe('Häkchen gespeichert', d.werke.filter((w) => w.ausPapierkartei).length === 1)
  await reiter('Kartei').click()
  const karten = () => page.locator('.kartei-karte').count()
  const alle = await karten()
  await page.getByLabel('Papierkartei').selectOption('ja')
  const ja = await karten()
  await page.getByLabel('Papierkartei').selectOption('nein')
  const nein = await karten()
  pruefe('Filter Papierkartei', ja === 1 && nein === alle - 1, `alle ${alle}, übernommen ${ja}, noch nicht ${nein}`)
  if (aus) await page.locator('.kartei-filter').screenshot({ path: `${aus}/kartei-filter.png` })
  await page.getByLabel('Papierkartei').selectOption('alle')
  const zeile = await page.locator('.kartei-karte', { hasText: 'Die Philosophie der Freiheit' }).innerText()
  pruefe('Häkchen erscheint nicht in der Druckzeile', !/Papierkartei/.test(zeile))

  // Projektnotiz
  await page.getByRole('button', { name: 'Ablage' }).click()
  await page.getByRole('menuitem', { name: /Berücksichtigte Quellen/ }).click()
  const notiz = page.getByRole('textbox', { name: 'Systematisch berücksichtigte Quellen' })
  await notiz.pressSequentially('Lexikon der Anthroposophie -- vollständig')
  if (aus) await page.getByRole('dialog').screenshot({ path: `${aus}/quellen.png` })
  await page.keyboard.press('Escape')
  pruefe('Notiz geschlossen mit Esc', (await page.getByRole('dialog').count()) === 0)
  await daten(page)
  await page.reload()
  await page.getByRole('button', { name: 'Ablage' }).click()
  await page.getByRole('menuitem', { name: /Berücksichtigte Quellen/ }).click()
  pruefe('Notiz bleibt nach dem Neuladen', (await notiz.inputValue()) === 'Lexikon der Anthroposophie – vollständig', await notiz.inputValue())
} catch (e) {
  pruefe('Ablauf ohne Abbruch', false, e.message.split('\n')[0])
}

await browser.close()
for (const e of ergebnisse) console.log(`${e.ok ? 'ok  ' : 'FEHL'} ${e.name}${e.info ? ` (${e.info})` : ''}`)
if (fehler.length) console.log('Seitenfehler:', fehler)
process.exit(ergebnisse.every((e) => e.ok) && !fehler.length ? 0 : 1)
