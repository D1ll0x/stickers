import type { Register } from 'claude-code'

const PANE = 'sticker-picker'
const MAX_COLS = 4
// Pane columns each sticker needs so the picture and both buttons fit side by side.
const CELL_COLS = 20
const colsFor = (width?: number) =>
  width ? Math.max(1, Math.min(MAX_COLS, Math.floor(width / CELL_COLS))) : MAX_COLS
const WIN = 12
const SIZE = 100
const BLANK = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"></svg>`
let firstRow = 0
let pending: string | null = null
const sentWith = new Map<string, string>()
let rowCount = 0
const GROUPS: { id: string; label: string; cats: [string, string][] }[] = [
  { id: 'hamsters', label: 'Hamsters', cats: [
    ['Blob: greetings', 'Greetings'],
    ['Blob: happy', 'Happy'],
    ['Blob: laughing', 'Laughing'],
    ['Blob: love', 'Love'],
    ['Blob: good', 'Good'],
    ['Blob: smart', 'Smart'],
    ['Blob: working', 'Working'],
    ['Blob: chill', 'Chill'],
    ['Blob: silly', 'Silly'],
    ['Blob: smug', 'Smug'],
    ['Blob: sus', 'Sus'],
    ['Blob: drama', 'Drama'],
    ['Blob: unimpressed', 'Unimpressed'],
    ['Blob: confused', 'Confused'],
    ['Blob: shocked', 'Shocked'],
    ['Blob: unhinged', 'Unhinged'],
    ['Blob: cringe', 'Cringe'],
    ['Blob: tired', 'Tired'],
    ['Blob: sad', 'Sad'],
    ['Blob: crying', 'Crying'],
    ['Blob: please', 'Please'],
    ['Blob: angry', 'Angry'],
    ['Blob: bad', 'Bad'],
    ['Blob: stop', 'Stop'],
    ['Blob: attempt', 'Attempt'],
    ['Blob: food', 'Food'],
    ['Blob: costumes', 'Costumes'],
  ] },
  { id: 'memes', label: 'Memes', cats: [
    ['Meme: greetings', 'Greetings'],
    ['Meme: happy', 'Happy'],
    ['Meme: laughing', 'Laughing'],
    ['Meme: love', 'Love'],
    ['Meme: good', 'Good'],
    ['Meme: smart', 'Smart'],
    ['Meme: working', 'Working'],
    ['Meme: chill', 'Chill'],
    ['Meme: silly', 'Silly'],
    ['Meme: smug', 'Smug'],
    ['Meme: sus', 'Sus'],
    ['Meme: drama', 'Drama'],
    ['Meme: unimpressed', 'Unimpressed'],
    ['Meme: confused', 'Confused'],
    ['Meme: shocked', 'Shocked'],
    ['Meme: unhinged', 'Unhinged'],
    ['Meme: cringe', 'Cringe'],
    ['Meme: tired', 'Tired'],
    ['Meme: sad', 'Sad'],
    ['Meme: crying', 'Crying'],
    ['Meme: please', 'Please'],
    ['Meme: angry', 'Angry'],
    ['Meme: bad', 'Bad'],
    ['Meme: stop', 'Stop'],
    ['Meme: attempt', 'Attempt'],
  ] },
]
const TABS: [string, string][] = [['recent', 'Recent'], ...GROUPS.map(g => [g.id, g.label] as [string, string])]
let group = 'hamsters'
const groupOf = (c: string) => (c.startsWith('Blob') ? 'hamsters' : 'memes')
const shortCat = new Map(GROUPS.flatMap(g => g.cats))

type Sticker = { file: string; name: string; desc: string; cat: string }

let all: Sticker[] = []
let query = ''
let cat = 'all'
const thumbs = new Map<string, string>()
let loadError = ''

async function load($: any) {
  try {
    all = JSON.parse(await $.fs.read(`${$.plugin.root}/catalog.json`)) as Sticker[]
    loadError = ''
    buildIndex()
  } catch (err) { all = []; loadError = String((err as Error)?.message ?? err) }
}

async function loadThumbs($: any) {
  if (thumbs.size > 0) return
  try {
    const map = JSON.parse(await $.fs.read(`${$.plugin.root}/thumbs.json`)) as Record<string, string>
    for (const [k, v] of Object.entries(map)) thumbs.set(k, v)
  } catch {}
}

// Recently sent stickers, newest first, kept across sessions in $.store.
const RECENT_KEY = 'recent'
const RECENT_MAX = 32
let recent: string[] = []
let recentLoaded = false

async function loadRecent($: any) {
  if (recentLoaded) return
  try {
    const v = await $.store.get(RECENT_KEY)
    recent = Array.isArray(v) ? v.filter((f: unknown): f is string => typeof f === 'string') : []
  } catch { recent = [] }
  recentLoaded = true
}

async function remember($: any, file: string) {
  await loadRecent($)
  recent = [file, ...recent.filter(f => f !== file)].slice(0, RECENT_MAX)
  try { await $.store.set(RECENT_KEY, recent) } catch {}
}

// Shorthand people type, mapped to words the descriptions actually use.
const SYN: Record<string, string[]> = {
  lol: ['laugh', 'lol', 'funny'], lmao: ['laugh', 'lmao'], lmfao: ['laugh'], haha: ['laugh'], xd: ['laugh'],
  ty: ['thank'], thx: ['thank'], thanks: ['thank'], tysm: ['thank'],
  gn: ['good night', 'bedtime', 'sleep'], night: ['night', 'bedtime', 'sleep'], gm: ['morning', 'coffee'],
  hi: ['hi', 'hello', 'howdy'], hey: ['hi', 'hello'], hello: ['hi', 'hello'], yo: ['hi', 'hello'],
  bye: ['bye', 'leaving', 'peace out', 'later', 'exit'], cya: ['bye', 'later'],
  omg: ['omg', 'shock', 'gasp', 'no way'], wtf: ['what', 'shock', 'bruh'], wth: ['what', 'shock'],
  mad: ['angry', 'mad', 'furious', 'rage'], angry: ['angry', 'mad', 'furious', 'rage'],
  ily: ['love', 'kiss', 'heart'], love: ['love', 'heart', 'kiss'], kiss: ['kiss', 'mwah'],
  cry: ['cry', 'tears', 'sob'], sad: ['sad', 'cry', 'tears'],
  idk: ['idk', 'no idea', 'clueless', 'confused'], huh: ['huh', 'confused'],
  yes: ['yes', 'approv', 'agree', 'thumbs'], ok: ['ok', 'got it', 'done', 'approv'], nice: ['nice', 'approv', 'cool'],
  no: ['nope', 'stop', 'no'], stop: ['stop', 'enough', 'hold up'], wait: ['wait', 'hold up', 'hold on'],
  sleep: ['sleep', 'tired', 'bed', 'nap'], tired: ['tired', 'exhausted', 'sleep'],
  hungry: ['hungry', 'eat', 'food', 'starving'], food: ['food', 'eat', 'snack', 'hungry'],
  money: ['money', 'cash', 'rich', 'paid'], rich: ['rich', 'money'],
  sus: ['sus', 'suspicious', 'side eye', 'skeptical'], cringe: ['cringe', 'awkward', 'yikes'],
  bruh: ['bruh', 'really', 'serious'], cat: ['cat', 'kitten'], dog: ['dog', 'pup'],
  gaming: ['gaming', 'game'], game: ['gaming', 'game'], hype: ['hype', 'let s go', 'excited'],
  scared: ['scared', 'dread', 'panic', 'oh no'], happy: ['happy', 'joy', 'yay'],
}

type Indexed = { s: Sticker; name: string; when: string; look: string; cat: string }
let index: Indexed[] = []
const norm = (t: string) => ' ' + t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' '

function buildIndex() {
  index = all.map(s => {
    const cut = s.desc.lastIndexOf(';')
    return {
      s,
      name: norm(s.name),
      when: norm(cut >= 0 ? s.desc.slice(cut + 1) : ''),
      look: norm(cut >= 0 ? s.desc.slice(0, cut) : s.desc),
      cat: norm(`${shortCat.get(s.cat) ?? s.cat} ${groupOf(s.cat) === 'hamsters' ? 'hamster blob' : 'meme'}`),
    }
  })
}

// Each typed word, plus plural/-ing trims and shorthand, as " word" (matches at a word start).
function variants(tok: string): string[] {
  const out = new Set([tok, ...(SYN[tok] ?? [])])
  if (tok.length > 3 && tok.endsWith('s')) out.add(tok.slice(0, -1))
  if (tok.length > 4 && tok.endsWith('ing')) out.add(tok.slice(0, -3))
  return [...out].map(v => norm(v).trimEnd()).filter(v => v.length > 1)
}

// Every word typed has to land somewhere; name hits rank above mood words, mood above looks.
function score(x: Indexed, toks: string[][]): number {
  let total = 0
  for (const alts of toks) {
    let best = 0
    for (const raw of alts) {
      // Short words (lol, ty, gn) only count as whole words, so lol isn't lollipop.
      const a = raw.length <= 4 ? raw + ' ' : raw
      if (x.name.includes(raw + ' ')) best = Math.max(best, 12)
      else if (x.name.includes(a)) best = Math.max(best, 8)
      if (x.when.includes(a)) best = Math.max(best, x.when.includes(a + ' ') ? 7 : 6)
      if (x.cat.includes(a)) best = Math.max(best, 5)
      if (x.look.includes(a)) best = Math.max(best, 3)
    }
    if (!best) return 0
    total += best
  }
  return total
}

function matches(): Sticker[] {
  const q = query.trim().toLowerCase()
  if (q) {
    if (index.length !== all.length) buildIndex()
    const toks = q.split(/\s+/).filter(Boolean).map(variants).filter(v => v.length)
    if (!toks.length) return []
    return index
      .map((x, i) => ({ x, i, sc: score(x, toks) }))
      .filter(r => r.sc > 0)
      .sort((a, b) => b.sc - a.sc || a.i - b.i)
      .map(r => r.x.s)
  }
  if (group === 'recent') {
    const byFile = new Map(all.map(s => [s.file, s]))
    return recent.map(f => byFile.get(f)).filter((s): s is Sticker => !!s)
  }
  return all.filter(s => groupOf(s.cat) === group && (cat === 'all' || s.cat === cat))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await load($)
    await loadRecent($)
    if (recent.length > 0) group = 'recent'
    await $.command.register({ name: 'sticker-picker', description: 'Open the sticker picker' })
    void $.ui.open({ id: PANE, title: 'Stickers' })
    return next(e)
  })

  on('command.run', { command: 'sticker-picker' }, async $ => {
    if (all.length === 0) await load($)
    await $.ui.open({ id: PANE, title: 'Stickers' })
    return { text: 'Sticker picker opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Svg } = $.ui.resolve(e) as any
    const redraw = () => $.ui.invalidate('ui.render')

    if (all.length === 0) await load($)
    if (all.length === 0) return <Text dimColor>Couldn't read your sticker list. {loadError}</Text>
    await loadRecent($)

    // bodyColumns is the pane's own width; viewport.columns is the whole window.
    const paneCols = (e.props as any)?.bodyColumns ?? e.viewport?.columns
    const COLS = colsFor(paneCols)
    const pct = `${Math.floor(100 / COLS)}%`
    // Stack Send over Add when a cell is too narrow to hold both side by side.
    const stackButtons = paneCols ? paneCols / COLS < 24 : false
    const searching = query.trim() !== ''
    const shown = matches()

    await loadThumbs($)

    const send = async (s: Sticker) => {
      await remember($, s.file)
      await $.prompt.submit({ text: `[sticker] ${s.file}`, asUser: true })
      redraw()
    }
    const add = (s: Sticker) => { pending = s.file; redraw() }
    const pick = (c: string) => { cat = c; firstRow = 0; redraw() }
    const setQuery = (v: string) => { query = v; firstRow = 0; redraw() }

    const cell = (s: Sticker, live: boolean) => {
      const b64 = live ? (thumbs.get(s.file) ?? '') : ''
      return (
        <Box key={`cell-${s.file}`} flexDirection="column" alignItems="center" flexGrow={1} flexShrink={1} width={pct} minWidth={0}>
          {Svg
            ? <Svg alt={s.name} width={SIZE} height={SIZE}
                source={b64
                  ? `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><image href="data:image/webp;base64,${b64}" width="${SIZE}" height="${SIZE}" preserveAspectRatio="xMidYMid meet"/></svg>`
                  : BLANK} />
            : <Text dimColor>{s.name}</Text>}
          <Box flexDirection={stackButtons ? 'column' : 'row'} alignItems="center" gap={stackButtons ? 0 : 1}>
            <Button key={`send-${s.file}`} label="Send" onPress={() => send(s)} />
            <Button key={`add-${s.file}`} label="Add" dimColor onPress={() => add(s)} />
          </Box>
        </Box>
      )
    }

    const rows = Array.from({ length: Math.ceil(shown.length / COLS) }, (_, r) => shown.slice(r * COLS, r * COLS + COLS))
    rowCount = rows.length
    if (firstRow > Math.max(0, rowCount - WIN)) firstRow = Math.max(0, rowCount - WIN)

    // Only categories that actually hold stickers get a chip.
    const used = new Set(all.map(s => s.cat))
    const chips = (GROUPS.find(g => g.id === group)?.cats ?? []).filter(([full]) => used.has(full))

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Input key="search" placeholder="Search: lol, sad cat, pizza, gn" value={query} submitLabel="search" autoFocus
              onInput={(v: string) => setQuery(v)}
              onSubmit={(v: string) => setQuery(v)} />
          </Box>
          {searching ? <Button key="clear-search" label="Clear" dimColor onPress={() => setQuery('')} /> : null}
        </Box>
        <Box flexDirection="row" gap={1}>
          {TABS.map(([id, label]) => (
            <Button key={`group-${id}`} label={label}
              {...(!searching && group === id ? { variant: 'primary' } : { dimColor: searching })}
              onPress={() => { group = id; cat = 'all'; query = ''; firstRow = 0; redraw() }} />
          ))}
        </Box>
        {!searching && group !== 'recent' && (
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            {[['all', 'All'] as [string, string], ...chips].map(([full, short]) => (
              <Button key={`cat-${group}-${short}`} label={short} dimColor={cat !== full}
                {...(cat === full ? { variant: 'secondary' } : {})}
                onPress={() => pick(full)} />
            ))}
          </Box>
        )}
        {searching && shown.length > 0 && <Text dimColor>{shown.length} match{shown.length === 1 ? '' : 'es'}, best first</Text>}
        {searching && shown.length === 0 && <Text dimColor>Nothing matches "{query.trim()}". Try a feeling like happy, tired or sus.</Text>}
        {!searching && group === 'recent' && shown.length === 0 && <Text dimColor>Stickers you send show up here.</Text>}
        {rows.map((row, r) => (
          <Box key={`row-${r}`} flexDirection="row" gap={1}>
            {row.map(st => cell(st, r >= firstRow && r < firstRow + WIN))}
            {Array.from({ length: COLS - row.length }, (_, k) => (
              <Box key={`pad-${r}-${k}`} flexGrow={1} flexShrink={1} width={pct} minWidth={0} />
            ))}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.scroll', async ($, e, next) => {
    if (e.requestId === PANE && rowCount > WIN) {
      const top = Math.max(0, Math.min(1, (e.offset) / Math.max(1, e.contentRows)))
      const want = Math.max(0, Math.min(rowCount - WIN, Math.floor(top * rowCount) - 3))
      if (Math.abs(want - firstRow) >= 2 || (want === 0 && firstRow !== 0) || (want === rowCount - WIN && firstRow !== want)) {
        firstRow = want
        $.ui.invalidate('ui.render')
      }
    }
    return next(e)
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const raw = e.props.text.trim()
    let m = /^\[sticker\] ([a-z0-9-]+\.webp)\s*([\s\S]*)$/.exec(raw)
    if (!m && sentWith.has(raw)) m = Object.assign([raw, sentWith.get(raw)!, raw], { index: 0, input: raw }) as RegExpExecArray
    if (!m) return next(e)
    const { Box, Svg, Text } = $.ui.resolve(e) as any
    await loadThumbs($)
    const b64 = thumbs.get(m[1]) ?? ''
    if (!Svg || !b64) return next(e)
    return (
      <Box width="100%" flexDirection="column" alignItems="flex-end" gap={1}>
        <Svg alt={`Sticker: ${m[1].replace(/\.webp$/, '')}`} width={140} height={140}
          source={`<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140" viewBox="0 0 140 140"><image href="data:image/webp;base64,${b64}" width="140" height="140" preserveAspectRatio="xMidYMid meet"/></svg>`} />
        {m[2] ? <Text>{m[2]}</Text> : null}
      </Box>
    )
  })

  on('prompt.submit', async ($, e, next) => {
    const kind = (e.origin as any)?.kind
    const typed = /^\[sticker\] ([a-z0-9-]+\.webp)/.exec(e.text)
    if (typed) { await remember($, typed[1]); return next(e) }
    if (!pending || !['composer', 'bridge', 'sdk', 'unclassified'].includes(kind) || e.command) return next(e)
    const file = pending
    pending = null
    sentWith.set(e.text.trim(), file)
    await remember($, file)
    $.ui.invalidate('ui.render')
    return next({ ...e, text: `[sticker] ${file} ${e.text}`.trim() })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Svg, Text } = $.ui.resolve(e) as any
    await loadThumbs($)
    const b64 = pending ? (thumbs.get(pending) ?? '') : ''
    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Button key="open-stickers" label="Stickers" dimColor
          onPress={() => $.ui.open({ id: PANE, title: 'Stickers' })} />
        {pending && Svg && b64
          ? <Svg alt={`Attached sticker: ${pending}`} width={40} height={40}
              source={`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><image href="data:image/webp;base64,${b64}" width="40" height="40" preserveAspectRatio="xMidYMid meet"/></svg>`} />
          : null}
        {pending ? <Text dimColor>goes with your next message</Text> : null}
        {pending
          ? <Button key="drop-sticker" label="Remove" dimColor onPress={() => { pending = null; $.ui.invalidate('ui.render') }} />
          : null}
      </Box>
    )
  })
}
