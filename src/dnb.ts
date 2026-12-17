import { leereAuflage, neueId, type Person } from './model'
import { auflagenNummer, besteIsbn, istIsbn, personAusLabel, seitenAusUmfang, untertitelAus, type Treffer } from './lobid'

// Katalogabfrage bei der Deutschen Nationalbibliothek (SRU, MARC21-XML). Offen, ohne Anmeldung, CORS erlaubt.

export interface MarcFeld {
  tag: string
  ind2: string
  unter: { code: string; wert: string }[]
}

export interface MarcDatensatz {
  leader: string
  kontrolle: Record<string, string>
  felder: MarcFeld[]
}

function dekodiere(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/**
 * Liest MARC21-XML. Bewusst ohne DOM, damit es im Browser und in Node gleich läuft. Unabhängig von der Reihenfolge der
 * Attribute und davon, ob ein Datensatz als „Bibliographic“ ausgewiesen ist (DNB ja, swisscovery nein).
 */
export function leseMarc(xml: string): MarcDatensatz[] {
  const saetze: MarcDatensatz[] = []
  for (const [, inhalt] of xml.matchAll(/<record\b[^>]*MARC21\/slim[^>]*>([\s\S]*?)<\/record>/g)) {
    const leader = dekodiere(inhalt.match(/<leader>([^<]*)<\/leader>/)?.[1] ?? '')
    const kontrolle: Record<string, string> = {}
    for (const [, tag, wert] of inhalt.matchAll(/<controlfield tag="(\d+)">([^<]*)<\/controlfield>/g)) kontrolle[tag] ??= dekodiere(wert)
    const felder: MarcFeld[] = []
    for (const [, attribute, rumpf] of inhalt.matchAll(/<datafield\b([^>]*)>([\s\S]*?)<\/datafield>/g)) {
      const tag = attribute.match(/\btag="(\d+)"/)?.[1]
      if (!tag) continue
      const ind2 = attribute.match(/\bind2="([^"]*)"/)?.[1] ?? ' '
      const unter = [...rumpf.matchAll(/<subfield code="([^"]+)">([^<]*)<\/subfield>/g)].map(([, code, wert]) => ({ code, wert: dekodiere(wert) }))
      felder.push({ tag, ind2, unter })
    }
    saetze.push({ leader, kontrolle, felder })
  }
  return saetze
}

const felder = (d: MarcDatensatz, tag: string) => d.felder.filter((f) => f.tag === tag)
const unter = (f: MarcFeld | undefined, code: string) => f?.unter.filter((u) => u.code === code).map((u) => u.wert) ?? []
const erstes = (f: MarcFeld | undefined, code: string) => unter(f, code)[0] ?? ''

/** Nicht mitsortierte Artikel sind in der DNB mit Steuerzeichen markiert: U+0098 … U+009C. */
const ohneSteuerzeichen = (s: string) => s.replace(/[\u0098\u009c¬]/g, '').replace(/\s{2,}/g, ' ').trim()
const ohneSatzzeichenAmEnde = (s: string) => s.replace(/[\s/:;,=]+$/, '').trim()
const ohneKlammern = (s: string) => s.replace(/^\[|\]$/g, '').trim()

/** Ort ohne Platzhalter: „[S.l.]“, „o.O.“ und Reste wie „@“ fallen weg, Klammern um echte Orte ebenso. */
function ort(text: string): string {
  const o = text
    .replace(/\[?\s*(s\.\s?l\.|o\.\s?o\.|ohne ort)\s*\]?/gi, '')
    .replace(/[@\[\]]/g, '')
    .replace(/\s{2,}/g, ' ')
  return ohneSatzzeichenAmEnde(o.trim())
}

/**
 * Ein Treffer pro gedrucktem Buch. E-Books, Hörbücher und andere Medien fallen weg. Autor ist, wer die Rolle aut oder cre
 * hat, oder die Hauptperson (100) ohne Rollenangabe, wie in Schweizer Katalogen üblich; Personen in 700 ohne Rolle sind
 * oft der Gegenstand des Buchs und zählen nicht.
 */
export function trefferAusMarc(d: MarcDatensatz, katalog: 'dnb' | 'slsp' = 'dnb'): Treffer | null {
  if (d.leader[6] !== 'a') return null
  if (felder(d, '337').some((f) => unter(f, 'b').includes('c'))) return null
  if (felder(d, '300').some((f) => /online-ressource/i.test(erstes(f, 'a')))) return null

  const titelFeld = felder(d, '245')[0]
  const titel = ohneSatzzeichenAmEnde(ohneSteuerzeichen(erstes(titelFeld, 'a')))
  if (!titel) return null

  const beteiligte = [...felder(d, '100'), ...felder(d, '700')].filter((f) => !unter(f, 't').length)
  const mitRolle = (rolle: string) => beteiligte.filter((f) => unter(f, '4').includes(rolle)).map((f) => erstes(f, 'a'))
  const istAutor = (f: MarcFeld) => {
    const rollen = unter(f, '4')
    return rollen.includes('aut') || rollen.includes('cre') || (f.tag === '100' && rollen.length === 0)
  }
  const autoren = beteiligte.filter(istAutor).map((f) => erstes(f, 'a'))
  const personen: Person[] =
    autoren.length > 0 ? autoren.map((a) => personAusLabel(a, 'autor')) : mitRolle('edt').map((a) => personAusLabel(a, 'hrsg'))

  const pub = felder(d, '264').find((f) => f.ind2 === '1') ?? felder(d, '260')[0] ?? felder(d, '264')[0]
  const edition = ohneSatzzeichenAmEnde(erstes(felder(d, '250')[0], 'a'))
  const nummer = auflagenNummer(edition)
  const { seiten, roemisch } = seitenAusUmfang(erstes(felder(d, '300')[0], 'a'))

  return {
    titel,
    untertitel: untertitelAus(unter(titelFeld, 'b').map(ohneSteuerzeichen)),
    personen,
    auflage: {
      ...leereAuflage(),
      id: neueId(),
      nummer,
      jahr: erstes(pub, 'c').match(/\d{4}/)?.[0] ?? '',
      verlag: ohneSatzzeichenAmEnde(ohneKlammern(erstes(pub, 'b'))),
      ort: ort(erstes(pub, 'a')),
      seiten,
      seitenRoemisch: roemisch,
      vermerk: nummer ? '' : edition,
      isbn: besteIsbn(felder(d, '020').flatMap((f) => unter(f, 'a'))),
      quelle: { katalog, id: d.kontrolle['001'] ?? '' },
    },
  }
}

/** CQL-Anfrage an die DNB. */
export function dnbAnfrage(autor: string, titel: string): string {
  const isbn = istIsbn(titel)
  if (isbn) return `num=${isbn}`
  const zitat = (s: string) => s.replace(/"/g, '').trim()
  const teile: string[] = []
  if (titel.trim()) teile.push(`tit="${zitat(titel)}"`)
  if (autor.trim()) teile.push(`per="${zitat(autor)}"`)
  return teile.join(' and ')
}

const SEITE = 100
const HOECHSTENS = 300

/** Pause vor dem zweiten Versuch nach einem Netzaussetzer */
const ZWEITER_VERSUCH = 400

const istAbbruch = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
/** Abgebrochen wegen des Zeitlimits der Quelle (katalog.ts), nicht weil die Suche nicht mehr gebraucht wird */
const nurZeitlimit = (signal?: AbortSignal) => signal?.reason instanceof DOMException && signal.reason.name === 'TimeoutError'

/**
 * Ausgaben aus der Deutschen Nationalbibliothek, bis zu drei Seiten zu je 100 Datensätzen.
 * Jede Seite bekommt bei einem Aussetzer einen zweiten Versuch; scheitern weitere Seiten trotzdem,
 * bleiben die Treffer der ersten. Nur wenn schon die erste Seite scheitert, gilt die DNB als nicht erreichbar.
 */
export async function sucheDnb(autor: string, titel: string, signal?: AbortSignal): Promise<Treffer[]> {
  const q = dnbAnfrage(autor, titel)
  if (!q) return []
  const abrufen = async (start: number) => {
    const url =
      'https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=MARC21-xml' +
      `&maximumRecords=${SEITE}&startRecord=${start}&query=${encodeURIComponent(q)}`
    const antwort = await fetch(url, { signal })
    if (!antwort.ok) throw new Error(`DNB antwortet mit ${antwort.status}`)
    return antwort.text()
  }
  const seite = async (start: number) => {
    try {
      return await abrufen(start)
    } catch (e) {
      if (istAbbruch(e) || signal?.aborted) throw e
      await new Promise((weiter) => setTimeout(weiter, ZWEITER_VERSUCH))
      return abrufen(start)
    }
  }
  const erste = await seite(1)
  const gesamt = parseInt(erste.match(/<numberOfRecords>(\d+)<\/numberOfRecords>/)?.[1] ?? '0', 10)
  const weitere = []
  for (let start = SEITE + 1; start <= Math.min(gesamt, HOECHSTENS); start += SEITE) weitere.push(seite(start))
  const ergebnisse = await Promise.allSettled(weitere)
  // Nach dem Zeitlimit zählt, was schon da ist; nur eine abgebrochene Suche liefert nichts
  if (signal?.aborted && !nurZeitlimit(signal)) throw new DOMException('abgebrochen', 'AbortError')
  const texte = [erste, ...ergebnisse.flatMap((e) => (e.status === 'fulfilled' ? [e.value] : []))]
  return texte.flatMap(leseMarc).map((d) => trefferAusMarc(d)).filter((t): t is Treffer => t !== null)
}
