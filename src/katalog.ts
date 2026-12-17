import { sucheDnb } from './dnb'
import { sucheSchweiz } from './schweiz'
import { gruppiere, istIsbn, sucheLobid, type Treffer, type WerkVorschlag } from './lobid'

// Fragt Deutsche Nationalbibliothek, hbz-Verbundkatalog und swisscovery gleichzeitig und führt die Ausgaben zusammen.

const textNormal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Dieselbe Ausgabe nur bei vollständiger Übereinstimmung von ISBN, Jahr, Auflagennummer, Umfang und Vermerk.
 * Verlage drucken neue Auflagen oft unter derselben ISBN nach. Eine fehlende Angabe ist kein Beleg für Gleichheit:
 * im Zweifel bleiben beide Treffer zur Auswahl.
 */
export function selbeAusgabe(a: Treffer, b: Treffer): boolean {
  const isbn = istIsbn(a.auflage.isbn)
  if (!isbn || isbn !== istIsbn(b.auflage.isbn)) return false
  return (['jahr', 'nummer', 'seiten', 'vermerk'] as const).every((f) => {
    const x = textNormal(a.auflage[f])
    return x !== '' || f === 'vermerk' ? x === textNormal(b.auflage[f]) : false
  })
}

/** Dieselbe Ausgabe aus mehreren Katalogen nur einmal. Im Zweifel bleiben beide zur Auswahl. */
export function ohneDoppelte(treffer: Treffer[]): Treffer[] {
  const behalten: Treffer[] = []
  for (const t of treffer) if (!behalten.some((b) => selbeAusgabe(b, t))) behalten.push(t)
  return behalten
}

/** So lange darf eine Quelle brauchen; wer länger braucht, fällt für diese Suche aus, die anderen zählen */
export const ZEITLIMIT = 15_000

/** Abbruchsignal einer Quelle: bei Abbruch der ganzen Suche oder nach dem Zeitlimit */
function mitZeitlimit(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; fertig: () => void } {
  const steuerung = new AbortController()
  const t = setTimeout(() => steuerung.abort(new DOMException('Zeitlimit', 'TimeoutError')), ms)
  const weiter = () => steuerung.abort(signal?.reason)
  signal?.addEventListener('abort', weiter)
  if (signal?.aborted) weiter()
  return {
    signal: steuerung.signal,
    fertig: () => {
      clearTimeout(t)
      signal?.removeEventListener('abort', weiter)
    },
  }
}

export async function sucheImKatalog(autor: string, titel: string, signal?: AbortSignal, zeitlimit = ZEITLIMIT): Promise<WerkVorschlag[]> {
  const quellen = [sucheDnb, sucheLobid, sucheSchweiz].map((suche) => {
    const q = mitZeitlimit(signal, zeitlimit)
    return suche(autor, titel, q.signal).finally(q.fertig)
  })
  const ergebnisse = await Promise.allSettled(quellen)
  if (signal?.aborted) throw new DOMException('abgebrochen', 'AbortError')
  const erfolgreich = ergebnisse.filter((e): e is PromiseFulfilledResult<Treffer[]> => e.status === 'fulfilled')
  if (erfolgreich.length === 0) {
    const grund = (ergebnisse[0] as PromiseRejectedResult).reason
    // Ein Zeitlimit ist kein Abbruch der Suche: die Oberfläche soll den Fehler zeigen, nicht weiter warten
    if (grund instanceof DOMException && (grund.name === 'AbortError' || grund.name === 'TimeoutError')) throw new Error('Kein Katalog hat rechtzeitig geantwortet')
    throw grund instanceof Error ? grund : new Error('Kein Katalog erreichbar')
  }
  return gruppiere(ohneDoppelte(erfolgreich.flatMap((e) => e.value)))
}

/**
 * Suche in der Rudolf Steiner Bibliothek Stuttgart (Rudolf Steiner Haus), viele Aufsätze anthroposophischer Autoren.
 * Ihr Katalog hat keine Schnittstelle für Programme; die Suche öffnet sich deshalb im Browser.
 */
export function steinerBibliothek(nachname: string, titel: string): string {
  const begriffe = [nachname, titel].map((s) => s.trim()).filter(Boolean).join(' ')
  return begriffe ? `https://bibliothek.rudolfsteinerhaus.org/Mediensuche/Einfache-Suche?search=${encodeURIComponent(begriffe)}` : ''
}
