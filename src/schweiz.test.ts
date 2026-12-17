import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { leseMarc } from './dnb'
import { schweizAnfrage, sucheSchweiz, trefferAusSchweiz } from './schweiz'

// Aufgezeichnet aus swisscovery: Lauer, Hans Erhard, Titel „Troxler“ (vier Datensätze)
const seite = readFileSync(new URL('../scripts/fixtures/slsp-troxler.xml', import.meta.url), 'utf8')

describe('swisscovery', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Anfrage nach Autor, Titel oder ISBN', () => {
    expect(schweizAnfrage('Lauer, Hans Erhard', 'Troxler')).toBe('alma.title="Troxler" and alma.creator="Lauer, Hans Erhard"')
    expect(schweizAnfrage('', '978-3-85636-249-2')).toBe('alma.isbn=9783856362492')
    expect(schweizAnfrage('  ', '  ')).toBe('')
  })

  it('Hauptautor ohne oder mit Rolle cre zählt, Personen ohne Rolle in 700 nicht', () => {
    const t = leseMarc(seite).map(trefferAusSchweiz)
    expect(t.map((x) => x?.personen.map((p) => p.nachname).join('/'))).toEqual(['Lauer', 'Lauer', 'Lauer/Widmer', 'Widmer/Lohri'])
    expect(t[0]?.auflage).toMatchObject({ ort: 'Zürich', verlag: 'P. Hunziker', jahr: '2009', seiten: '203', quelle: { katalog: 'slsp', id: '991032556759705501' } })
    expect(t[3]?.untertitel).toBe('Schweizer Arzt, Philosoph, Pädagoge und Politiker')
  })

  it('fragt die SRU-Schnittstelle und liest die Treffer', async () => {
    const abruf = vi.fn(async (_url: string) => new Response(seite))
    vi.stubGlobal('fetch', abruf)
    const t = await sucheSchweiz('Lauer, Hans Erhard', 'Troxler')
    expect(t).toHaveLength(4)
    expect(String(abruf.mock.calls[0][0])).toMatch(/^https:\/\/swisscovery\.slsp\.ch\/view\/sru\/41SLSP_NETWORK\?.*recordSchema=marcxml/)
  })
})
