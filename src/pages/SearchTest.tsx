import { useRef, useState } from 'react'
import { Check, ChevronDown, SearchX, Trash2, Upload } from 'lucide-react'
import { Select } from 'radix-ui'
import { cn } from '@/lib/utils'
import { Confirm, EmptyState, ErrorAlert, Page, PageHeader, SearchField } from '@/components/common'
import { Button } from '@/components/ui/button'
import { parseAuto } from '@/lib/importParser'
import { normalize } from '@/lib/search'
import uml from '@/lib/uml.json'

type Entry = { id: string; question: string; answer: string; chapter?: string }
type Collection = { name: string; entries: Entry[] }
const builtin: Collection = { name: 'UML – kompletní otázky', entries: uml }
const storageKey = 'testiky.search.collections.v1'

function SearchSelect({ label, value, options, onChange, className }: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger aria-label={label} className={cn(
        'group flex h-9 min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg border border-input px-3 text-left text-sm font-medium outline-none transition-colors dark:bg-input/30',
        'hover:border-ring/60 focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:border-ring [&>span:first-child]:truncate',
        className,
      )}>
        <Select.Value />
        <Select.Icon asChild>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content position="popper" sideOffset={5} collisionPadding={12}
          className="z-50 max-h-(--radix-select-content-available-height) w-(--radix-select-trigger-width) overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg duration-100 animate-in fade-in-0 zoom-in-95">
          <Select.Viewport className="max-h-[min(18rem,var(--radix-select-content-available-height))] p-1">
            {options.map(option => (
              <Select.Item key={option.value} value={option.value}
                className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-[state=checked]:font-medium data-[state=checked]:text-primary data-highlighted:bg-accent data-highlighted:text-accent-foreground">
                <Select.ItemText><span className="wrap-anywhere">{option.label}</span></Select.ItemText>
                <Select.ItemIndicator><Check className="size-4 text-primary" /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

function readCollections(): Collection[] {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(data) ? data.filter(c => typeof c?.name === 'string' &&
      Array.isArray(c.entries) && c.entries.every((e: Entry) =>
        typeof e?.question === 'string' && typeof e.answer === 'string')) : []
  } catch {
    return []
  }
}

export default function SearchTest() {
  const [collections, setCollections] = useState(readCollections)
  const [selected, setSelected] = useState(0)
  const [query, setQuery] = useState('')
  const [field, setField] = useState<'question' | 'answer'>('question')
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const all = [builtin, ...collections]
  const current = all[selected]
  const needle = normalize(query.trim())
  const results = current.entries.filter(entry =>
    normalize(entry[field]).includes(needle) ||
    (field === 'question' && entry.id === needle.replace(/^#/, '')))

  function choose(index: number) {
    setSelected(index)
    setQuery('')
    setError('')
  }

  function save(next: Collection[], index: number) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setCollections(next)
      choose(index)
    } catch {
      setError('Změny se nepodařilo uložit. Zkontroluj volné místo a oprávnění úložiště prohlížeče.')
    }
  }

  async function upload(file: File) {
    try {
      const { questions, skipped, errors } = parseAuto(await file.text(), file.name)
      if (errors.length || skipped.length || !questions.length) {
        setError(errors[0] || skipped[0] || 'Soubor neobsahuje žádné otázky.')
        return
      }
      const entries = questions.map((q, i) => {
        const correct = q.answers.filter(a => a.correct)
        const lines = q.type === 'match' ? q.pairs.map(p => p.left + ' → ' + p.right)
          : (correct.length ? correct : q.answers).map(a => a.text)
        return { id: String(i + 1), question: q.text, answer: [...lines, q.explanation].join('\n').trim() }
      })
      if (entries.some(e => !e.answer)) {
        setError('U každé otázky musí být odpověď.')
        return
      }
      let name = file.name
      let suffix = 2
      while (all.some(c => c.name === name)) name = file.name + ' (' + suffix++ + ')'
      save([...collections, { name, entries }], all.length)
    } catch {
      setError('Soubor se nepodařilo přečíst. Vyber CSV nebo JSON v kódování UTF-8.')
    }
  }

  return (
    <Page className="max-w-4xl">
      <PageHeader title="Test hledání" description="Vyber sadu a hledej i bez diakritiky."
        actions={<>
          <input ref={fileInput} hidden type="file" accept=".csv,.json" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }} />
          <Button onClick={() => fileInput.current?.click()}><Upload /> Nahrát sadu</Button>
        </>}
      />
      <div className="space-y-4 rounded-xl border bg-card p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <SearchSelect label="Sada otázek" className="flex-1" value={String(selected)}
            onChange={value => choose(Number(value))}
            options={all.map((c, i) => ({ value: String(i), label: `${c.name} (${c.entries.length})` }))} />
          {selected > 0 && <Confirm
            trigger={<Button variant="outline" size="icon" aria-label="Smazat sadu"><Trash2 /></Button>}
            title={`Smazat sadu „${current.name}“ z prohlížeče?`} destructive confirmLabel="Smazat"
            onConfirm={() => save(collections.filter((_, i) => i !== selected - 1), 0)}
          />}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <SearchSelect label="Hledat podle" className="sm:w-36" value={field}
            onChange={value => setField(value === 'answer' ? 'answer' : 'question')}
            options={[{ value: 'question', label: 'Otázka' }, { value: 'answer', label: 'Odpověď' }]} />
          <SearchField value={query} onChange={setQuery} className="min-w-0"
            placeholder={field === 'question' ? 'Text nebo číslo otázky…' : 'Text odpovědi…'} />
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Nahraj CSV se sloupci <code>otázka;odpověď</code> nebo JSON s polem objektů <code>question</code> a <code>answer</code>.
          Vlastní sady zůstanou jen v tomto prohlížeči.
        </p>
        <ErrorAlert error={error} />
      </div>
      <p role="status" className="my-5 text-sm text-muted-foreground tabular-nums">Nalezeno {results.length} z {current.entries.length}</p>
      {!results.length && <EmptyState icon={SearchX} title="Žádná shoda"
        action={<Button variant="outline" onClick={() => setQuery('')}>Vymazat hledání</Button>} />}
      <div className="space-y-4">
        {results.map(entry => (
          <article key={entry.id} className="rounded-xl border bg-card p-5 wrap-anywhere">
            <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="rounded-md bg-accent px-2 py-1 font-semibold text-accent-foreground">#{entry.id}</span>
              {entry.chapter}
            </div>
            <h2 className="text-lg font-semibold">{entry.question}</h2>
            <p className="mt-2 text-sm leading-6 whitespace-pre-line">{entry.answer}</p>
          </article>
        ))}
      </div>
    </Page>
  )
}
