// Prüft die Katalogsuche, wenn lobid ausfällt und die DNB Aussetzer hat. Aufruf: node scripts/katalog.mjs <url>
// Die DNB-Antworten sind aus dem echten Katalog aufgezeichnet (fixtures/dnb-seite.xml, 165 Treffer gemeldet,
// also zwei Seiten); Ausfälle werden simuliert. So hängt die Prüfung nicht an der Verbindung.
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const DNB = readFileSync(new URL('./fixtures/dnb-seite.xml', import.meta.url), 'utf8')
// Aus swisscovery aufgezeichnet: Lauer, Hans Erhard, Titel „Troxler“
const SCHWEIZ = readFileSync(new URL('./fixtures/slsp-troxler.xml', import.meta.url), 'utf8')
const antwort = (r) => r.fulfill({ status: 200, contentType: 'application/xml', body: DNB })
const seiteEins = (r) => new URL(r.request().url()).searchParams.get('startRecord') === '1'

const [url = 'http://localhost:4321/'] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN })
const ergebnisse = []
const pruefe = (name, ok, info = '') => ergebnisse.push({ name, ok, info })
const fehler = []

async function suche(einrichten) {
  const kontext = await browser.newContext()
  const p = await kontext.newPage()
  p.on('pageerror', (e) => fehler.push(e.message))
  await p.route('https://lobid.org/**', (r) => r.fulfill({ status: 404, body: 'Not Found' }))
  await p.route('https://services.dnb.de/**', antwort)
  await p.route('https://swisscovery.slsp.ch/**', (r) => r.abort('internetdisconnected'))
  await einrichten?.(p)
  await p.goto(url)
  await p.getByLabel('Nachname, Person 1').fill('Steiner')
  await p.getByLabel('Nachname, Person 1').press('Enter')
  await p.keyboard.type('Philosophie der Freiheit')
  return { p, kontext }
}
const vorschlaege = (p) => p.locator('.vorschlag-anzahl').first().waitFor({ timeout: 20000 }).then(() => p.locator('.vorschlag-anzahl').count()).catch(() => 0)

// 0. DNB und lobid fallen aus: swisscovery allein liefert Vorschläge
{
  const { p, kontext } = await suche(async (p) => {
    await p.route('https://services.dnb.de/**', (r) => r.abort('internetdisconnected'))
    await p.route('https://swisscovery.slsp.ch/**', (r) => r.fulfill({ status: 200, contentType: 'application/xml', body: SCHWEIZ }))
  })
  const n = await vorschlaege(p)
  const text = n ? await p.locator('.vorschlag-anzahl').first().locator('..').innerText() : ''
  pruefe('Ohne DNB und lobid kommen Vorschläge aus swisscovery', n > 0 && /Troxler/.test(await p.locator('body').innerText()), `${n} Werke ${text.slice(0, 60)}`)
  await kontext.close()
}

// 1. lobid fällt aus: die DNB allein liefert Vorschläge
{
  const { p, kontext } = await suche()
  const n = await vorschlaege(p)
  pruefe('Ohne lobid kommen Vorschläge aus der DNB', n > 0, `${n} Werke`)
  await kontext.close()
}

// 2. Zweite DNB-Seite scheitert beide Male: die erste Seite bleibt
{
  const { p, kontext } = await suche((p) =>
    p.route('https://services.dnb.de/**', (r) => (seiteEins(r) ? antwort(r) : r.abort('internetdisconnected'))),
  )
  const n = await vorschlaege(p)
  pruefe('Scheitert eine weitere DNB-Seite, bleibt die erste', n > 0, `${n} Werke`)
  await kontext.close()
}

// 2b. Zweite DNB-Seite antwortet nie: nach dem Zeitlimit der Quelle kommen die Treffer der ersten Seite
{
  const { p, kontext } = await suche((p) => p.route('https://services.dnb.de/**', (r) => (seiteEins(r) ? antwort(r) : undefined)))
  const n = await p.locator('.vorschlag-anzahl').first().waitFor({ timeout: 25000 }).then(() => p.locator('.vorschlag-anzahl').count()).catch(() => 0)
  pruefe('Hängt eine weitere DNB-Seite, kommen nach dem Zeitlimit die Treffer der ersten', n > 0, `${n} Werke`)
  await kontext.close()
}

// 3. Erste DNB-Seite hat einen einmaligen Aussetzer: der zweite Versuch trägt
{
  let erste = true
  const { p, kontext } = await suche((p) =>
    p.route('https://services.dnb.de/**', (r) => {
      if (erste && seiteEins(r)) {
        erste = false
        return r.abort('internetdisconnected')
      }
      return antwort(r)
    }),
  )
  const n = await vorschlaege(p)
  pruefe('Einmaliger Aussetzer: zweiter Versuch liefert Vorschläge', n > 0, `${n} Werke`)
  await kontext.close()
}

// 4. Gar kein Katalog: Meldung mit „Noch einmal versuchen“, danach Vorschläge
{
  let gesperrt = true
  const { p, kontext } = await suche((p) => p.route('https://services.dnb.de/**', (r) => (gesperrt ? r.abort('internetdisconnected') : antwort(r))))
  const knopf = p.getByRole('button', { name: 'Noch einmal versuchen' })
  const da = await knopf.waitFor({ timeout: 20000 }).then(() => true).catch(() => false)
  pruefe('Kein Katalog: Meldung mit „Noch einmal versuchen“', da)
  gesperrt = false
  if (da) await knopf.click()
  const n = await vorschlaege(p)
  pruefe('Noch einmal versuchen bringt Vorschläge', n > 0, `${n} Werke`)
  await kontext.close()
}

// 5. Rudolf Steiner Bibliothek Stuttgart: Link öffnet deren Suche mit Nachname und Titel
{
  const kontext = await browser.newContext({ viewport: { width: 1360, height: 900 } })
  const p = await kontext.newPage()
  await p.route('https://lobid.org/**', (r) => r.abort())
  await p.route('https://services.dnb.de/**', (r) => r.abort())
  await p.route('https://swisscovery.slsp.ch/**', (r) => r.abort())
  await p.goto(url)
  // Erst tippen, wenn das Fenster schreiben darf; bis dahin ist die Oberfläche gesperrt
  await p.locator('.app-inhalt:not([inert])').waitFor()
  const link = p.getByRole('link', { name: /Rudolf Steiner Bibliothek/ })
  pruefe('Ohne Angaben kein Link nach Stuttgart', (await link.count()) === 0)
  await p.getByLabel('Nachname, Person 1').fill('Lauer')
  await p.getByRole('combobox', { name: 'Titel' }).fill('Troxler')
  await p.keyboard.press('Escape')
  const ziel = await link.getAttribute('href')
  pruefe('Link nach Stuttgart mit Nachname und Titel', ziel === 'https://bibliothek.rudolfsteinerhaus.org/Mediensuche/Einfache-Suche?search=Lauer%20Troxler' && (await link.getAttribute('target')) === '_blank', ziel)
  if (process.argv[3]) await p.locator('.kopfangaben').screenshot({ path: `${process.argv[3]}/stuttgart-link.png` })
  await kontext.close()
}

await browser.close()
for (const e of ergebnisse) console.log(`${e.ok ? 'ok  ' : 'FEHL'} ${e.name}${e.info ? ` (${e.info})` : ''}`)
if (fehler.length) console.log('Seitenfehler:', fehler)
process.exit(ergebnisse.every((e) => e.ok) && !fehler.length ? 0 : 1)
