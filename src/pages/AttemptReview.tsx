import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, Flag, Lightbulb, Pencil, RotateCcw, SearchX, Trophy, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import type { Attempt, AttemptAnswer } from '@/lib/types'
import { errMsg, fmtDate, fmtDuration, modeLabel, scoreTone, testLink } from '@/lib/format'
import { isIdQuery, makeQuestionMatcher } from '@/lib/search'
import { cn } from '@/lib/utils'
import { EmptyState, ErrorAlert, Loading, Page, QuestionId, SearchField } from '@/components/common'
import { RichText } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

type Filter = 'all' | 'wrong' | 'right'

const tone = { good: 'text-success', mid: 'text-warning', bad: 'text-destructive', neutral: 'text-muted-foreground' }

export default function AttemptReview() {
  const { id } = useParams()
  const { session, profile } = useAuth()
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [items, setItems] = useState<AttemptAnswer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  // aktuální vlaječky uživatele (platí napříč pokusy); pořadí řídí snapshot z odevzdání
  const [flags, setFlags] = useState<Set<number> | null>(null)

  useEffect(() => {
    ;(async () => {
      const [a, b] = await Promise.all([
        supabase.from('attempts').select('*, profiles(display_name, email)').eq('id', Number(id)).maybeSingle(),
        supabase.from('attempt_answers').select('*').eq('attempt_id', Number(id)).order('position'),
      ])
      if (a.error || b.error) return setError(errMsg(a.error || b.error))
      if (!a.data) return setError('Tenhle pokus neexistuje, nebo k němu nemáš přístup.')
      const att = a.data as Attempt
      const rows = (b.data as AttemptAnswer[]) ?? []
      // otázky s vlaječkou první, jinak pořadí z testu
      rows.sort((x, y) => Number(!!y.flagged) - Number(!!x.flagged) || x.position - y.position)
      setAttempt(att)
      setItems(rows)
      if (att.user_id === session?.user.id && rows.length) {
        const f = await supabase.from('question_flags').select('question_id').in('question_id', rows.map((r) => r.question_id))
        if (!f.error) setFlags(new Set(f.data.map((r) => Number(r.question_id))))
      }
    })()
  }, [id, session?.user.id])

  const matcher = useMemo(() => makeQuestionMatcher(query), [query])
  const visible = items.filter(
    (it) =>
      (filter === 'all' || (filter === 'wrong' ? !it.is_correct : it.is_correct)) &&
      matcher(it.question_id, it.question_text, ...it.answers.map((a) => `${a.text} ${a.match_text ?? ''}`)),
  )

  if (error) return <Page><ErrorAlert error={error} /></Page>
  if (!attempt) return <Loading />

  const pct = Number(attempt.score_pct)
  const isOwn = attempt.user_id === session?.user.id
  const wrong = items.filter((i) => !i.is_correct).length
  const right = items.length - wrong
  const duration = fmtDuration(attempt.started_at, attempt.finished_at)

  const flaggedCount = items.filter((i) => i.flagged).length

  async function toggleFlag(qid: number) {
    if (!flags) return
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
  }

  function jumpTo(it: AttemptAnswer) {
    const go = () => document.getElementById(`r-${it.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (!visible.some((v) => v.id === it.id)) {
      setFilter('all')
      setQuery('')
      setTimeout(go, 50)
    } else go()
  }

  return (
    <Page>
      <div className="mb-3 text-sm text-muted-foreground">
        {isOwn ? <Link to="/history" className="hover:text-foreground">Historie</Link> : <Link to={`/admin/tests/${attempt.test_id}?tab=results`} className="hover:text-foreground">Výsledky testu</Link>}
      </div>

      <section className="mb-6 rounded-2xl border bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold sm:text-3xl">
              {attempt.test_title}
              {modeLabel(attempt.mode) && (
                <span className="ml-3 inline-block rounded-full bg-accent px-2.5 py-0.5 align-middle text-xs font-semibold text-accent-foreground">
                  {modeLabel(attempt.mode)}
                </span>
              )}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {!isOwn && (
                <>
                  <span className="font-medium text-foreground">{attempt.profiles?.display_name}</span> ({attempt.profiles?.email}),{' '}
                </>
              )}
              odevzdáno {fmtDate(attempt.finished_at)}
              {duration && <>, čas {duration}</>}
            </p>
          </div>
          <div className={cn('font-heading text-5xl leading-none font-bold tabular-nums sm:text-6xl', tone[scoreTone(pct)])}>
            {Math.round(pct)}
            <span className="ml-1 text-2xl sm:text-3xl">%</span>
          </div>
        </div>

        <div className="mt-6">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
            <div className="bg-success" style={{ width: `${items.length ? (right / items.length) * 100 : 0}%` }} />
            <div className="bg-destructive/80" style={{ width: `${items.length ? (wrong / items.length) * 100 : 0}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-success" /> Správně <b className="tabular-nums">{right}</b></span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-destructive/80" /> Špatně <b className="tabular-nums">{wrong}</b></span>
            <span className="text-muted-foreground">z {attempt.total_count} otázek</span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {attempt.test_id && isOwn && (
            <Button asChild><Link to={testLink(attempt.test_id, attempt.mode)}><RotateCcw /> {attempt.mode === 'sim' ? 'Nová simulace' : attempt.mode === 'flagged' ? 'Znovu označené' : 'Zkusit znovu'}</Link></Button>
          )}
          {attempt.test_id && (
            <Button variant="outline" asChild><Link to={`/leaderboard/${attempt.test_id}`}><Trophy /> Žebříček</Link></Button>
          )}
          {profile?.is_admin && attempt.test_id && (
            <Button variant="ghost" asChild><Link to={`/admin/tests/${attempt.test_id}`}><Pencil /> Upravit test</Link></Button>
          )}
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_272px]">
        <div className="min-w-0">
          <div className="sticky top-14 z-20 -mx-1 mb-4 flex flex-wrap items-center gap-3 bg-background/90 px-1 py-2 backdrop-blur">
            <SearchField value={query} onChange={setQuery} placeholder="Najít otázku podle ID nebo textu" />
            <ToggleGroup type="single" variant="outline" value={filter} onValueChange={(v) => v && setFilter(v as Filter)}>
              <ToggleGroupItem value="all" className="px-3">Vše {items.length}</ToggleGroupItem>
              <ToggleGroupItem value="wrong" className="px-3">Chyby {wrong}</ToggleGroupItem>
              <ToggleGroupItem value="right" className="px-3">Správně {right}</ToggleGroupItem>
            </ToggleGroup>
          </div>

          {visible.length === 0 ? (
            <EmptyState icon={SearchX} title={isIdQuery(query) ? 'Otázka s tímhle ID v testu není' : 'Nic neodpovídá hledání'}>
              Zkus jiné ID nebo přepni filtr.
            </EmptyState>
          ) : (
            <div className="space-y-4">
              {visible.map((it) => (
                <ReviewItem
                  key={it.id}
                  item={it}
                  own={isOwn}
                  flagOn={flags ? flags.has(it.question_id) : it.flagged}
                  onFlag={flags ? () => toggleFlag(it.question_id) : undefined}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="hidden rounded-2xl border bg-card p-5 lg:sticky lg:top-[76px] lg:block">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-semibold">Přehled</h3>
            <span className="text-sm text-muted-foreground tabular-nums">{right} / {items.length}</span>
          </div>
          {flaggedCount > 0 && (
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-warning">
              <Flag className="size-3.5 fill-current" /> Označené {flaggedCount} jsou první
            </div>
          )}
          <div className="-mr-2 grid max-h-[calc(100vh-200px)] grid-cols-[repeat(auto-fill,minmax(36px,1fr))] gap-1.5 overflow-y-auto py-1 pr-2 pl-1">
            {items.map((it) => (
              <button
                key={it.id}
                title={`Otázka ${it.position}, ID ${it.question_id}${it.flagged ? ', označeno' : ''}`}
                onClick={() => jumpTo(it)}
                className={cn(
                  'relative h-9 rounded-md text-xs font-semibold tabular-nums transition-opacity hover:opacity-80',
                  it.is_correct ? 'bg-success-soft text-success' : 'bg-danger-soft text-destructive',
                  it.flagged && 'ring-2 ring-warning ring-inset',
                )}
              >
                {it.position}
                {it.flagged && <Flag className="absolute -top-1 -right-1 size-3 fill-warning text-warning" strokeWidth={2.5} />}
              </button>
            ))}
          </div>
        </aside>
      </div>
    </Page>
  )
}

function ReviewItem({ item, own, flagOn, onFlag }: { item: AttemptAnswer; own: boolean; flagOn: boolean; onFlag?: () => void }) {
  const sel = new Set(item.selected_answer_ids.map(Number))
  return (
    <article id={`r-${item.id}`} className={cn('scroll-mt-24 rounded-xl border bg-card p-5 sm:p-6', item.flagged && 'border-warning/50')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'grid size-6 place-items-center rounded-full',
            item.is_correct ? 'bg-success text-background' : 'bg-destructive text-background',
          )}
          aria-label={item.is_correct ? 'Správně' : 'Špatně'}
        >
          {item.is_correct ? <Check className="size-3.5" strokeWidth={3} /> : <X className="size-3.5" strokeWidth={3} />}
        </span>
        <span className="text-sm font-medium">Otázka {item.position}</span>
        <QuestionId id={item.question_id} />
        {item.question_type === 'match' && <Badge variant="secondary">Přiřazování</Badge>}
        {item.question_type !== 'match' && sel.size === 0 && <Badge variant="outline" className="text-warning">Bez odpovědi</Badge>}
        {onFlag ? (
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={flagOn}
            onClick={onFlag}
            title={flagOn ? 'Zrušit vlaječku' : 'Označit vlaječkou'}
            className={cn('ml-auto h-7 px-2 text-muted-foreground', flagOn && 'bg-warning-soft text-warning hover:bg-warning-soft hover:text-warning')}
          >
            <Flag className={cn(flagOn && 'fill-current')} />
            {flagOn ? 'Označeno' : 'Označit'}
          </Button>
        ) : (
          flagOn && (
            <Badge variant="outline" className="ml-auto gap-1 border-warning/50 text-warning">
              <Flag className="fill-current" /> Označeno
            </Badge>
          )
        )}
      </div>
      <RichText text={item.question_text} className="leading-relaxed font-medium" />
      {item.question_type === 'match' ? (
        <MatchReview item={item} own={own} />
      ) : (
      <ul className="mt-4 space-y-1.5">
        {item.answers.map((a) => {
          const picked = sel.has(a.id)
          const state = picked && a.is_correct ? 'hit' : picked ? 'wrong' : a.is_correct ? 'missed' : 'none'
          return (
            <li
              key={a.id}
              className={cn(
                'flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm',
                (state === 'hit' || state === 'missed') && 'border-success/50 bg-success-soft font-medium',
                state === 'wrong' && 'border-destructive/40 bg-danger-soft',
                state === 'none' && 'text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'mt-px grid size-5 shrink-0 place-items-center rounded-full',
                  (state === 'hit' || state === 'missed') && 'bg-success text-background',
                  state === 'wrong' && 'bg-destructive text-background',
                  state === 'none' && 'border',
                )}
              >
                {(state === 'hit' || state === 'missed') && <Check className="size-3.5" strokeWidth={3} />}
                {state === 'wrong' && <X className="size-3.5" strokeWidth={3} />}
              </span>
              <RichText as="span" text={a.text} className="min-w-0 flex-1" />
              {state !== 'none' && (
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                    state === 'hit' && 'bg-success text-background',
                    state === 'missed' && 'border border-success/60 text-success',
                    state === 'wrong' && 'bg-destructive text-background',
                  )}
                >
                  {state === 'hit' ? (own ? 'Tvoje, správně' : 'Vybráno, správně') : state === 'wrong' ? (own ? 'Tvoje, špatně' : 'Vybráno, špatně') : 'Správná odpověď'}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      )}
      {item.explanation && (
        <div className="mt-4 flex gap-2.5 rounded-lg bg-muted px-3.5 py-3 text-sm text-muted-foreground">
          <Lightbulb className="mt-0.5 size-4 shrink-0" />
          <RichText text={item.explanation} className="min-w-0 flex-1" />
        </div>
      )}
    </article>
  )
}

function MatchReview({ item, own }: { item: AttemptAnswer; own: boolean }) {
  const chosen = item.selected_matches ?? {}
  const pairs = item.answers.filter((a) => a.text !== '')
  return (
    <div className="mt-4 overflow-hidden rounded-lg border">
      <div className="hidden grid-cols-[1fr_1fr] gap-4 border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground sm:grid">
        <span>Položka</span>
        <span>{own ? 'Tvoje přiřazení' : 'Přiřazení'}</span>
      </div>
      <ul className="divide-y">
        {pairs.map((a) => {
          const pick = chosen[String(a.id)]
          const ok = pick != null && pick.trim() === (a.match_text ?? '').trim()
          return (
            <li key={a.id} className="grid gap-1.5 px-3 py-2.5 text-sm sm:grid-cols-[1fr_1fr] sm:gap-4">
              <RichText text={a.text} className="min-w-0" />
              <div className="flex min-w-0 items-start gap-2">
                {ok ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={2.5} />
                ) : (
                  <X className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={2.5} />
                )}
                <div className="min-w-0">
                  {pick != null ? (
                    <RichText as="span" text={pick} className={cn('font-medium', ok ? 'text-success' : 'text-destructive line-through decoration-destructive/50')} />
                  ) : (
                    <span className="text-warning">nepřiřazeno</span>
                  )}
                  {!ok && (
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      správně: <RichText as="span" text={a.match_text ?? ''} className="font-medium text-success" />
                    </div>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
