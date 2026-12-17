import { leseMarc, trefferAusMarc, type MarcDatensatz } from './dnb'
import { istIsbn, type Treffer } from './lobid'

// Katalogabfrage bei swisscovery, dem Verbund der Schweizer Hochschul- und Forschungsbibliotheken (SLSP), u. a. mit der
// Universitätsbibliothek Basel. Offene SRU-Schnittstelle, CORS erlaubt, MARC21 wie bei der DNB.

const SRU = 'https://swisscovery.slsp.ch/view/sru/41SLSP_NETWORK'
const HOECHSTENS = 100

/** CQL-Anfrage an swisscovery. */
export function schweizAnfrage(autor: string, titel: string): string {
  const isbn = istIsbn(titel)
  if (isbn) return `alma.isbn=${isbn}`
  const zitat = (s: string) => s.replace(/"/g, '').trim()
  const teile: string[] = []
  if (titel.trim()) teile.push(`alma.title="${zitat(titel)}"`)
  if (autor.trim()) teile.push(`alma.creator="${zitat(autor)}"`)
  return teile.join(' and ')
}

export const trefferAusSchweiz = (d: MarcDatensatz) => trefferAusMarc(d, 'slsp')

/** Gedruckte Ausgaben aus swisscovery, bis zu 100 Datensätze. */
export async function sucheSchweiz(autor: string, titel: string, signal?: AbortSignal): Promise<Treffer[]> {
  const q = schweizAnfrage(autor, titel)
  if (!q) return []
  const url = `${SRU}?version=1.2&operation=searchRetrieve&recordSchema=marcxml&maximumRecords=${HOECHSTENS}&query=${encodeURIComponent(q)}`
  const antwort = await fetch(url, { signal })
  if (!antwort.ok) throw new Error(`swisscovery antwortet mit ${antwort.status}`)
  return leseMarc(await antwort.text())
    .map(trefferAusSchweiz)
    .filter((t): t is Treffer => t !== null)
}
