import { useEffect, useRef } from 'react'
import { mitGedankenstrich } from './format'

/** Notiz zum ganzen Projekt: systematisch berücksichtigte Quellen. Wird mit dem Datenbestand gespeichert und gesichert. */
export function QuellenDialog({ quellen, onAendern, onSchliessen }: { quellen: string; onAendern: (q: string) => void; onSchliessen: () => void }) {
  const feld = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    feld.current?.focus()
    const t = (e: KeyboardEvent) => e.key === 'Escape' && onSchliessen()
    window.addEventListener('keydown', t)
    return () => window.removeEventListener('keydown', t)
  }, [onSchliessen])
  return (
    <div className="ueberlagerung" role="dialog" aria-modal="true" aria-label="Systematisch berücksichtigte Quellen">
      <div className="papier import-dialog">
        <h2>Systematisch berücksichtigte Quellen</h2>
        <p className="leise">Bücher, deren Bibliographien vollständig durchgegangen sind, und Lexika, die komplett durchgearbeitet sind. Die Notiz gilt für das ganze Projekt und wird mit gesichert.</p>
        <textarea
          ref={feld}
          className="quellen-notiz"
          aria-label="Systematisch berücksichtigte Quellen"
          rows={16}
          value={quellen}
          onChange={(e) => {
            const f = e.target
            const { text, marke } = mitGedankenstrich(f.value, f.selectionStart)
            // Sofort im Feld ersetzen, damit die Schreibmarke bleibt, wo getippt wurde
            if (text !== f.value) {
              f.value = text
              f.setSelectionRange(marke, marke)
            }
            onAendern(text)
          }}
        />
        <div className="knopfreihe">
          <button type="button" className="knopf haupt" onClick={onSchliessen}>
            Schließen <kbd>Esc</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
