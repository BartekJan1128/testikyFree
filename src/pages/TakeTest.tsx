import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Copy, Dices, Flag, FlagOff, HelpCircle, Loader2, Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { toast } from 'sonner'
import { errMsg, shuffle, SIM_SIZE } from '@/lib/format'
import { cn } from '@/lib/utils'
import { EmptyState, ErrorAlert, Loading, Page } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { RichText } from '@/components/RichText'
import { MatchQuestion, type MatchValue } from '@/components/MatchQuestion'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

type TakeAnswer = { id: number; text: string }
type TakeQuestion = { id: number; type: 'choice' | 'match'; text: string; multiple: boolean; answers: TakeAnswer[]; options: string[] }
type TakeTestData = {
  id: number
  title: string
  description: string
  shuffle_questions: boolean
  shuffle_answers: boolean
  questions: TakeQuestion[]
}
type Solution = { correct: number[]; pairs: Record<string, string> }
type ProgressState = {
  order: number[]
  answerOrder: Record<number, number[]>
  selected: Record<number, number[]>
  /** přiřazování: question_id -> { answer_id: index možnosti } */
  matches: Record<number, MatchValue>
  startedAt: string
  idx: number
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

function loadProgress(key: string): ProgressState | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as ProgressState) : null
  } catch {
    return null
  }
}
function saveProgress(key: string, p: ProgressState | null) {
  try {
    if (p) localStorage.setItem(key, JSON.stringify(p))
    else localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

const plural = (n: number) => (n === 1 ? 'otázku' : n >= 2 && n <= 4 ? 'otázky' : 'otázek')

export default function TakeTest() {
  const { id } = useParams()
  const testId = Number(id)
  const { session } = useAuth()
  const navigate = useNavigate()
  // režim: celý test / simulace (náhodných SIM_SIZE) / jen otázky s vlaječkou; každý má vlastní uložený průběh
  const [params] = useSearchParams()
  const rawMode = params.get('mode') ?? (params.get('sim') === '1' ? 'sim' : 'full')
  const mode: 'full' | 'sim' | 'flagged' = rawMode === 'sim' || rawMode === 'flagged' ? rawMode : 'full'
  const subset = mode !== 'full'
  const storageKey = `testiky:progress:${session?.user.id}:${testId}${subset ? `:${mode}` : ''}`

  const [test, setTest] = useState<TakeTestData | null>(null)
  const [progress, setProgress] = useState<ProgressState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [noFlags, setNoFlags] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [flags, setFlags] = useState<Set<number>>(new Set())
  // nápověda „?“: načtená řešení a otázky, u kterých je právě zobrazené
  const [solutions, setSolutions] = useState<Record<number, Solution>>({})
  const [revealed, setRevealed] = useState<Set<number>>(new Set())
  const [loadingHint, setLoadingHint] = useState(false)

  useEffect(() => {
    ;(async () => {
      const { data, error } = await supabase.rpc('get_test_for_taking', { p_test_id: testId })
      if (error) return setError(errMsg(error))
      const t = data as TakeTestData
      const fl = await supabase
        .from('question_flags')
        .select('question_id')
        .in('question_id', t.questions.map((q) => q.id))
      const flagged = new Set((fl.data ?? []).map((r) => Number(r.question_id)))
      setFlags(flagged)
      setTest(t)
      const ids = new Set(t.questions.map((q) => q.id))
      const saved = loadProgress(storageKey)
      const savedOk =
        saved &&
        saved.order.length > 0 &&
        saved.order.every((x) => ids.has(x)) &&
        // označené: rozdělaný běh pokračuje se svou sadou, i když se mezitím vlaječky změnily
        (mode === 'flagged' || saved.order.length === (mode === 'sim' ? Math.min(SIM_SIZE, ids.size) : ids.size))
      if (saved && savedOk) {
        setProgress({ ...saved, matches: saved.matches ?? {} })
        return
      }
      if (mode === 'flagged' && flagged.size === 0) {
        if (fl.error) return setError(errMsg(fl.error))
        return setNoFlags(true)
      }
      // simulace: náhodných SIM_SIZE otázek; označené: jen s vlaječkou; bez míchání zůstanou v pořadí testu
      const pool =
        mode === 'sim' ? new Set(shuffle(t.questions).slice(0, SIM_SIZE).map((q) => q.id)) : mode === 'flagged' ? flagged : null
      const picked = pool ? t.questions.filter((q) => pool.has(q.id)) : t.questions
      const order = (t.shuffle_questions ? shuffle(picked) : picked).map((q) => q.id)
      const answerOrder: Record<number, number[]> = {}
      t.questions.forEach((q) => {
        answerOrder[q.id] = (t.shuffle_answers ? shuffle(q.answers) : q.answers).map((a) => a.id)
      })
      setProgress({ order, answerOrder, selected: {}, matches: {}, startedAt: new Date().toISOString(), idx: 0 })
    })()
  }, [testId, storageKey, mode])

  useEffect(() => {
    if (progress) saveProgress(storageKey, progress)
  }, [progress, storageKey])

  useEffect(() => {
    document.querySelector('[data-current]')?.scrollIntoView({ block: 'nearest' })
  }, [progress?.idx])

  const byId = useMemo(() => new Map(test?.questions.map((q) => [q.id, q]) ?? []), [test])
  const total = progress?.order.length ?? 0
  const q = progress ? byId.get(progress.order[progress.idx]) : undefined
  const answers = useMemo(() => {
    if (!q || !progress) return []
    const m = new Map(q.answers.map((a) => [a.id, a]))
    return (progress.answerOrder[q.id] ?? q.answers.map((a) => a.id)).map((aid) => m.get(aid)).filter(Boolean) as TakeAnswer[]
  }, [q, progress])

  const go = useCallback(
    (idx: number) => setProgress((p) => (p ? { ...p, idx: Math.max(0, Math.min(p.order.length - 1, idx)) } : p)),
    [],
  )

  const toggle = useCallback(
    (aid: number) => {
      if (!q) return
      setProgress((p) => {
        if (!p) return p
        const cur = p.selected[q.id] ?? []
        const next = q.multiple ? (cur.includes(aid) ? cur.filter((x) => x !== aid) : [...cur, aid]) : cur.includes(aid) ? [] : [aid]
        return { ...p, selected: { ...p.selected, [q.id]: next } }
      })
    },
    [q],
  )

  // vlaječky jsou uložené v DB u uživatele a platí napříč pokusy
  const toggleFlag = useCallback(
    async (qid: number) => {
      const on = !flags.has(qid)
      const apply = (v: boolean) =>
        setFlags((f) => {
          const n = new Set(f)
          if (v) n.add(qid)
          else n.delete(qid)
          return n
        })
      apply(on)
      const { error } = on
        ? await supabase.from('question_flags').upsert({ question_id: qid }, { onConflict: 'user_id,question_id', ignoreDuplicates: true })
        : await supabase.from('question_flags').delete().eq('question_id', qid)
      if (error) {
        apply(!on)
        toast.error(`Vlaječku se nepodařilo uložit: ${errMsg(error)}`)
      }
    },
    [flags],
  )

  async function toggleHint(qid: number) {
    if (revealed.has(qid)) {
      setRevealed((r) => {
        const n = new Set(r)
        n.delete(qid)
        return n
      })
      return
    }
    if (!solutions[qid]) {
      setLoadingHint(true)
      const { data, error } = await supabase.rpc('get_question_solution', { p_question_id: qid })
      setLoadingHint(false)
      if (error) return toast.error(`Správnou odpověď se nepodařilo načíst: ${errMsg(error)}`)
      const sol = data as Solution
      setSolutions((s) => ({ ...s, [qid]: { correct: (sol.correct ?? []).map(Number), pairs: sol.pairs ?? {} } }))
    }
    setRevealed((r) => new Set(r).add(qid))
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${what} zkopírováno`)
    } catch {
      toast.error('Kopírování se nepovedlo')
    }
  }

  // klávesové zkratky: A–Z / 1–9 výběr, šipky navigace
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!progress || confirmOpen || q?.type === 'match' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowRight') return go(progress.idx + 1)
      if (e.key === 'ArrowLeft') return go(progress.idx - 1)
      const k = e.key.toUpperCase()
      let i = -1
      if (/^[1-9]$/.test(k)) i = Number(k) - 1
      else if (/^[A-Z]$/.test(k)) i = LETTERS.indexOf(k)
      if (i >= 0 && answers[i]) {
        e.preventDefault()
        toggle(answers[i].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [progress, answers, toggle, go, confirmOpen, q])

  if (error && !test)
    return (
      <Page className="space-y-4">
        <ErrorAlert error={error} />
        <Button variant="outline" asChild><Link to="/"><ArrowLeft /> Zpět na testy</Link></Button>
      </Page>
    )
  if (noFlags)
    return (
      <Page className="space-y-4">
        <EmptyState icon={FlagOff} title="Nemáš žádné otázky s vlaječkou">
          Při vyplňování testu si otázky označ tlačítkem Označit, pak si je tady můžeš procvičit samostatně.
        </EmptyState>
        <div className="flex justify-center">
          <Button variant="outline" asChild><Link to="/"><ArrowLeft /> Zpět na testy</Link></Button>
        </div>
      </Page>
    )
  if (!test || !progress || !q) return <Loading label="Načítám test" />

  const selected = progress.selected[q.id] ?? []
  const isAnswered = (qid: number) => {
    const qq = byId.get(qid)
    if (qq?.type === 'match') return Object.keys(progress.matches[qid] ?? {}).length >= qq.answers.length
    return (progress.selected[qid] ?? []).length > 0
  }
  const answeredCount = progress.order.filter(isAnswered).length
  const unanswered = total - answeredCount
  const isLast = progress.idx === total - 1
  const flaggedSet = flags
  const isFlagged = flaggedSet.has(q.id)
  const solution = revealed.has(q.id) ? solutions[q.id] : undefined
  // označené otázky v pořadí testu
  const flaggedList = progress.order.map((qid, i) => ({ qid, i })).filter((x) => flaggedSet.has(x.qid))

  function buildAnswers() {
    const out: Record<number, number[] | Record<number, string>> = { ...progress!.selected }
    for (const [qid, m] of Object.entries(progress!.matches)) {
      const qq = byId.get(Number(qid))
      if (!qq) continue
      const pairs: Record<number, string> = {}
      for (const [aid, idx] of Object.entries(m)) if (qq.options[idx] != null) pairs[Number(aid)] = qq.options[idx]
      out[Number(qid)] = pairs
    }
    return out
  }

  async function submit() {
    if (!progress) return
    setSubmitting(true)
    const { data, error } = await supabase.rpc('submit_attempt', {
      p_test_id: testId,
      p_answers: buildAnswers(),
      p_started_at: progress.startedAt,
      ...(subset ? { p_question_ids: progress.order, p_mode: mode } : {}),
    })
    if (error) {
      setSubmitting(false)
      setConfirmOpen(false)
      return setError(errMsg(error))
    }
    saveProgress(storageKey, null)
    navigate(`/attempt/${data}`, { replace: true })
  }

  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">Testy</Link>
          <h1 className="flex min-w-0 items-center gap-3 text-2xl font-bold">
            <span className="truncate">{test.title}</span>
            {mode === 'sim' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">
                <Dices className="size-3.5" /> Simulace · {total} otázek
              </span>
            )}
            {mode === 'flagged' && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning">
                <Flag className="size-3.5 fill-current" /> Označené · {total} {total === 1 ? 'otázka' : total >= 2 && total <= 4 ? 'otázky' : 'otázek'}
              </span>
            )}
          </h1>
        </div>
        <Button variant="outline" onClick={() => setConfirmOpen(true)}>
          <Send /> Odevzdat
        </Button>
      </div>

      <ErrorAlert error={error} className="mb-6" />

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_272px]">
        <section className="rounded-2xl border bg-card p-5 sm:p-8">
          <div className="mb-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                Otázka <span className="font-semibold text-foreground tabular-nums">{progress.idx + 1}</span> z {total}
              </span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => copy(String(q.id), 'ID')}
                  title="Zkopírovat ID otázky"
                  className="group/id inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs tabular-nums transition-colors hover:bg-muted hover:text-foreground"
                >
                  ID {q.id}
                  <Copy className="size-3.5 opacity-60 group-hover/id:opacity-100" />
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => copy(q.text, 'Text otázky')}
                  title="Zkopírovat text otázky"
                  aria-label="Zkopírovat text otázky"
                  className="-my-1 size-7"
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => toggleHint(q.id)}
                  disabled={loadingHint}
                  aria-pressed={!!solution}
                  title={solution ? 'Skrýt správnou odpověď' : 'Ukázat správnou odpověď'}
                  aria-label={solution ? 'Skrýt správnou odpověď' : 'Ukázat správnou odpověď'}
                  className={cn('-my-1 size-7', solution && 'bg-success-soft text-success hover:bg-success-soft hover:text-success')}
                >
                  {loadingHint ? <Loader2 className="animate-spin" /> : <HelpCircle />}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={isFlagged}
                  onClick={() => toggleFlag(q.id)}
                  className={cn('-my-1 h-7 px-2', isFlagged && 'bg-warning-soft text-warning hover:bg-warning-soft hover:text-warning')}
                >
                  <Flag className={cn(isFlagged && 'fill-current')} />
                  {isFlagged ? 'Označeno' : 'Označit'}
                </Button>
              </span>
            </div>
            <Progress value={((progress.idx + 1) / total) * 100} className="h-1" />
          </div>

          <RichText as="div" text={q.text} className="font-heading text-xl leading-snug font-semibold sm:text-[1.4rem]" />
          <p className="mt-2 text-sm text-muted-foreground">
            {q.type === 'match'
              ? 'Ke každé položce přiřaď správnou možnost.'
              : q.multiple
                ? 'Správných odpovědí je víc, označ všechny.'
                : 'Vyber jednu odpověď.'}
          </p>

          {q.type === 'match' ? (
            <div className="mt-6">
              <MatchQuestion
                key={q.id}
                items={answers}
                options={q.options}
                value={progress.matches[q.id] ?? {}}
                onChange={(v) => setProgress((p) => (p ? { ...p, matches: { ...p.matches, [q.id]: v } } : p))}
              />
              {solution && (
                <div className="mt-4 overflow-hidden rounded-lg border border-success/50 bg-success-soft">
                  <div className="border-b border-success/30 px-3 py-2 text-xs font-medium text-success">Správné přiřazení</div>
                  <ul className="divide-y divide-success/20">
                    {answers.map((a) => (
                      <li key={a.id} className="grid gap-1 px-3 py-2 text-sm sm:grid-cols-[1fr_1fr] sm:gap-4">
                        <RichText as="span" text={a.text} className="min-w-0" />
                        <span className="flex min-w-0 items-start gap-1.5 font-medium text-success">
                          <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2.5} />
                          <RichText as="span" text={solution.pairs[String(a.id)] ?? ''} className="min-w-0" />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
          <div className="mt-6 space-y-2.5" role={q.multiple ? 'group' : 'radiogroup'}>
            {answers.map((a, i) => {
              const on = selected.includes(a.id)
              const correct = !!solution?.correct.includes(a.id)
              return (
                <button
                  key={a.id}
                  type="button"
                  role={q.multiple ? 'checkbox' : 'radio'}
                  aria-checked={on}
                  onClick={() => toggle(a.id)}
                  className={cn(
                    'group flex w-full items-start gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    on ? 'border-primary/60 bg-accent/50' : 'hover:border-foreground/20 hover:bg-muted/60',
                    correct && 'border-success/60 bg-success-soft ring-2 ring-success/40 hover:border-success/60 hover:bg-success-soft',
                  )}
                >
                  <span
                    className={cn(
                      'mt-px grid size-7 shrink-0 place-items-center border text-xs font-semibold transition-colors',
                      q.multiple ? 'rounded-md' : 'rounded-full',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground group-hover:border-foreground/30',
                    )}
                  >
                    {on && q.multiple ? <Check className="size-4" strokeWidth={3} /> : LETTERS[i]}
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5 leading-relaxed">
                    <RichText as="span" text={a.text} className={cn(on && 'font-medium')} />
                  </span>
                  {correct && (
                    <span className="mt-0.5 shrink-0 rounded-full bg-success px-2 py-0.5 text-xs font-medium text-background">Správná</span>
                  )}
                </button>
              )
            })}
          </div>
          )}

          <div className="mt-8 flex items-center gap-2">
            <Button variant="ghost" onClick={() => go(progress.idx - 1)} disabled={progress.idx === 0}>
              <ArrowLeft /> Předchozí
            </Button>
            <span className="hidden flex-1 text-center text-xs text-muted-foreground sm:block">
              {q.type === 'match'
                ? 'Šipky přepínají otázky'
                : `Klávesy A–${LETTERS[Math.max(0, answers.length - 1)]} vybírají, šipky přepínají otázky`}
            </span>
            <span className="flex-1 sm:hidden" />
            {isLast ? (
              <Button size="lg" onClick={() => setConfirmOpen(true)}><Send /> Odevzdat test</Button>
            ) : (
              <Button size="lg" onClick={() => go(progress.idx + 1)}>Další <ArrowRight /></Button>
            )}
          </div>
        </section>

        <aside className="flex flex-col rounded-2xl border bg-card p-5 lg:sticky lg:top-[76px] lg:max-h-[calc(100dvh-230px)]">
          <div className="mb-3 flex shrink-0 items-baseline justify-between">
            <h3 className="font-semibold">Přehled</h3>
            <span className="text-sm text-muted-foreground tabular-nums">{answeredCount} / {total}</span>
          </div>
          {flaggedList.length > 0 && (
            <div className="mb-3 shrink-0 border-b pb-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-warning">
                <Flag className="size-3.5 fill-current" /> Označené {flaggedList.length}
              </div>
              <div className="flex max-h-[84px] flex-wrap gap-1.5 overflow-y-auto p-1">
                {flaggedList.map(({ qid, i }) => (
                  <button
                    key={qid}
                    onClick={() => go(i)}
                    title={`Otázka ${i + 1}, ID ${qid}`}
                    className={cn(
                      'h-8 min-w-9 rounded-md bg-warning-soft px-2 text-xs font-semibold text-warning tabular-nums ring-1 ring-warning/50 transition-colors ring-inset hover:bg-warning/20',
                      i === progress.idx && 'ring-2 ring-foreground ring-offset-2 ring-offset-card',
                    )}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="-mr-2 grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1.5 overflow-y-auto py-1 pr-2 pl-1">
            {progress.order.map((qid, i) => {
              const answered = isAnswered(qid)
              const current = i === progress.idx
              const flagged = flaggedSet.has(qid)
              return (
                <button
                  key={qid}
                  data-current={current || undefined}
                  onClick={() => go(i)}
                  title={`Otázka ${i + 1}, ID ${qid}${flagged ? ', označeno' : ''}`}
                  className={cn(
                    'relative h-9 rounded-md text-xs font-semibold tabular-nums transition-colors',
                    answered ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent',
                    flagged && !current && 'ring-2 ring-warning ring-inset',
                    current && 'ring-2 ring-foreground ring-offset-2 ring-offset-card',
                  )}
                >
                  {i + 1}
                  {flagged && (
                    <Flag className="absolute -top-1 -right-1 size-3 fill-warning text-warning" strokeWidth={2.5} />
                  )}
                </button>
              )
            })}
          </div>
          <p className="mt-4 shrink-0 text-xs leading-relaxed text-muted-foreground">
            Odpovědi se průběžně ukládají v tomhle prohlížeči, takže test můžeš zavřít a dokončit později.
          </p>
        </aside>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !submitting && setConfirmOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Odevzdat test?</AlertDialogTitle>
            <AlertDialogDescription>
              {unanswered > 0
                ? `Zbývá ti ${unanswered} ${plural(unanswered)} bez odpovědi. Ty se počítají jako špatně.`
                : 'Máš zodpovězeno všechno. Po odevzdání už odpovědi nejde změnit.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Zpět k testu</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault()
                submit()
              }}
            >
              {submitting && <Loader2 className="animate-spin" />}
              Odevzdat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  )
}
