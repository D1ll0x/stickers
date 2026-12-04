import type { Register } from 'claude-code'

const PANE = 'sticker-picker'
const MAX_COLS = 4
// Pane columns each sticker needs so the picture and both buttons fit side by side.
const CELL_COLS = 20
const colsFor = (width?: number) =>
  width ? Math.max(1, Math.min(MAX_COLS, Math.floor(width / CELL_COLS))) : MAX_COLS
// Rows drawn per page. Every sticker on the page gets its picture, so nothing goes blank,
// and the pane never holds more than a page of pictures, so it stays quick.
const PAGE_ROWS = 6
const SIZE = 100
let pending: string | null = null
const sentWith = new Map<string, string>()

// The catalog's 50-odd categories folded into a handful of moods, shared by hamsters and memes.
const MOODS: [string, string, string[]][] = [
  ['hi', 'Hi / bye', ['greetings']],
  ['happy', 'Happy', ['happy', 'good']],
  ['lol', 'LOL', ['laughing', 'silly', 'attempt']],
  ['love', 'Love', ['love', 'please']],
  ['chill', 'Chill', ['chill', 'working', 'smart']],
  ['smug', 'Smug', ['smug']],
  ['sus', 'Sus', ['sus', 'drama']],
  ['shock', 'Shocked', ['shocked']],
  ['unhinged', 'Unhinged', ['unhinged']],
  ['huh', 'Huh?', ['confused', 'unimpressed']],
  ['cringe', 'Cringe', ['cringe', 'bad']],
  ['tired', 'Tired', ['tired']],
  ['sad', 'Sad', ['sad', 'crying']],
  ['angry', 'Angry / no', ['angry', 'stop']],
  ['food', 'Food', ['food']],
  ['fits', 'Costumes', ['costumes']],
]
const moodOfCat = new Map(MOODS.flatMap(([id, , cats]) => cats.map(c => [c, id] as [string, string])))
const moodLabel = new Map(MOODS.map(([id, label]) => [id, label]))
const isBlob = (c: string) => c.startsWith('Blob')
const moodOf = (c: string) => moodOfCat.get(c.replace(/^.*?:\s*/, '').trim()) ?? 'chill'

type Sticker = { file: string; name: string; desc: string; cat: string }

let all: Sticker[] = []
let query = ''
let mood = 'all'
let recentMode = false
let showBlob = true
let showMeme = true
let page = 0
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

// Recently sent stickers, newest first, and the hamster/meme toggles, kept across sessions in $.store.
const RECENT_KEY = 'recent'
const TYPES_KEY = 'types'
const RECENT_MAX = 32
let recent: string[] = []
let prefsLoaded = false

async function loadPrefs($: any) {
  if (prefsLoaded) return
  try {
    const v = await $.store.get(RECENT_KEY)
    recent = Array.isArray(v) ? v.filter((f: unknown): f is string => typeof f === 'string') : []
  } catch { recent = [] }
  try {
    const t = await $.store.get(TYPES_KEY)
    if (t && typeof t === 'object' && (t.blob || t.meme)) { showBlob = !!t.blob; showMeme = !!t.meme }
  } catch {}
  prefsLoaded = true
}

async function remember($: any, file: string) {
  await loadPrefs($)
  recent = [file, ...recent.filter(f => f !== file)].slice(0, RECENT_MAX)
  try { await $.store.set(RECENT_KEY, recent) } catch {}
}

// Shorthand and feelings people type, mapped to words the descriptions actually use.
const SYN: Record<string, string[]> = {
  lol: ['laugh', 'funny', 'lol', 'lmao'], lmao: ['laugh', 'lmao', 'lol'], lmfao: ['laugh', 'lmao'], haha: ['laugh'], xd: ['laugh'],
  dead: ['dead', 'dying', 'laugh', 'rip'], dying: ['dying', 'dead', 'laugh'], funny: ['laugh', 'funny'],
  ty: ['thank'], thx: ['thank'], thanks: ['thank'], tysm: ['thank'],
  gn: ['night', 'bedtime', 'sleep'], night: ['night', 'bedtime', 'sleep'], gm: ['morning', 'coffee'], morning: ['morning', 'coffee'],
  hi: ['hi', 'hello', 'howdy'], hey: ['hi', 'hello'], hello: ['hi', 'hello'], yo: ['hi', 'hello'], sup: ['hi', 'hello'],
  bye: ['bye', 'leaving', 'peace', 'later', 'exit'], cya: ['bye', 'later'], leaving: ['leaving', 'out', 'exit', 'bye'],
  omg: ['omg', 'shock', 'gasp', 'no way'], wtf: ['what', 'shock', 'bruh'], wth: ['what', 'shock'], wow: ['wow', 'amazed', 'shock', 'impressed'],
  mad: ['angry', 'mad', 'furious', 'rage'], angry: ['angry', 'mad', 'furious', 'rage'], pissed: ['angry', 'furious'], ugh: ['annoyed', 'ugh', 'grumpy'],
  ily: ['love', 'kiss', 'heart'], love: ['love', 'heart', 'kiss'], kiss: ['kiss', 'mwah'], hug: ['hug', 'comfort'], miss: ['missing', 'lonely', 'love'],
  cute: ['cute', 'aww', 'wholesome'], aww: ['aww', 'cute', 'wholesome'], shy: ['shy', 'blush', 'flustered'], flirt: ['flirty', 'flirt', 'kiss'],
  cry: ['cry', 'tears', 'sob'], crying: ['cry', 'tears', 'sob'], sad: ['sad', 'cry', 'tears'], sorry: ['sorry', 'please', 'puppy'],
  idk: ['idk', 'no idea', 'clueless', 'confused'], huh: ['huh', 'confused'], what: ['what', 'huh', 'confused'], hmm: ['hmm', 'thinking', 'pondering'],
  think: ['thinking', 'pondering', 'hmm'], thinking: ['thinking', 'pondering', 'hmm'],
  yes: ['yes', 'approv', 'agree', 'thumbs'], yay: ['yay', 'celebrat', 'happy'], ok: ['ok', 'got it', 'done', 'approv'], okay: ['ok', 'got it'],
  nice: ['nice', 'approv', 'cool'], good: ['good', 'nice', 'approv'], cool: ['cool', 'sunglasses', 'unbothered'],
  no: ['nope', 'stop', 'no'], nope: ['nope', 'no', 'out'], stop: ['stop', 'enough', 'hold up'], wait: ['wait', 'hold up', 'hold on'],
  pls: ['please', 'pleading', 'begging'], please: ['please', 'pleading', 'begging'],
  sleep: ['sleep', 'tired', 'bed', 'nap'], sleepy: ['sleep', 'tired', 'bed'], tired: ['tired', 'exhausted', 'sleep'], bored: ['bored', 'blank', 'meh'],
  hungry: ['hungry', 'eat', 'food', 'starving'], food: ['food', 'eat', 'snack', 'hungry'], eat: ['eat', 'food', 'snack'],
  drink: ['drink', 'beer', 'soda', 'coffee'], drunk: ['beer', 'drink'],
  money: ['money', 'cash', 'rich', 'paid'], rich: ['rich', 'money'], broke: ['broke', 'job', 'money'],
  sus: ['sus', 'suspicious', 'side eye', 'skeptical'], cringe: ['cringe', 'awkward', 'yikes'], awkward: ['awkward', 'cringe'],
  gross: ['gross', 'ew', 'disgust', 'stink'], ew: ['ew', 'gross', 'disgust'], eww: ['ew', 'gross', 'disgust'],
  nervous: ['nervous', 'awkward', 'uneasy'], scared: ['scared', 'dread', 'panic', 'oh no', 'horror'], creepy: ['creepy', 'cursed', 'uncanny'],
  bruh: ['bruh', 'disbelief', 'unimpressed'], smh: ['facepalm', 'disappointed'], facepalm: ['facepalm'],
  cat: ['cat', 'kitten'], cats: ['cat', 'kitten'], dog: ['dog', 'pup'], dogs: ['dog', 'pup'],
  gaming: ['gaming', 'game'], game: ['gaming', 'game'], gym: ['gym', 'flex', 'strong'], work: ['work', 'grind', 'busy', 'coding'],
  hype: ['hype', 'let s go', 'excited'], letsgo: ['let s go', 'hype'], party: ['party', 'celebrat'], bday: ['birthday'], birthday: ['birthday'],
  xmas: ['christmas'], christmas: ['christmas', 'santa'], halloween: ['halloween', 'spooky'],
  happy: ['happy', 'joy', 'yay'], proud: ['proud', 'emotional'], smug: ['smug', 'heh'], chill: ['chill', 'relax', 'unbothered'],
  crazy: ['unhinged', 'insane', 'losing'], chaos: ['chaos', 'fire', 'panic'], fine: ['fine', 'this is fine'],
  liar: ['lying', 'lie', 'cap'], cap: ['cap', 'lie', 'lying'], roast: ['roast', 'laughing at'],
}
// Little words that don't say anything about the sticker.
const STOP = new Set(['a', 'an', 'the', 'i', 'im', 'me', 'my', 'is', 'to', 'so', 'and', 'of', 'u', 'you', 'ur', 'it', 'that', 'this', 'with', 'for', 'when', 'like'])

type Indexed = { s: Sticker; i: number; blob: boolean; mood: string; fields: [string[], number][] }
let index: Indexed[] = []
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)

function buildIndex() {
  index = all.map((s, i) => {
    const cut = s.desc.lastIndexOf(';')
    const look = cut >= 0 ? s.desc.slice(0, cut) : s.desc
    const when = cut >= 0 ? s.desc.slice(cut + 1) : ''
    const blob = isBlob(s.cat)
    const m = moodOf(s.cat)
    return {
      s, i, blob, mood: m,
      fields: [
        [words(s.name), 4],
        [words(when), 3],
        [words(`${moodLabel.get(m) ?? ''} ${s.cat.replace(/^.*?:/, '')} ${blob ? 'hamster blob' : 'meme'}`), 2.5],
        [words(look), 1.5],
      ],
    }
  })
}

// True when a and b differ by at most one letter (added, dropped or swapped).
function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0, j = 0, diff = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++diff > 1) return false
    if (a.length > b.length) i++
    else if (b.length > a.length) j++
    else { i++; j++ }
  }
  return diff + (a.length - i) + (b.length - j) <= 1
}

// How loosely a typed word may match. Each word uses the strictest level anything matches at,
// so "lol" finds laughing stickers and never lollipop, and "money" never finds monkey;
// only a word nothing matches whole falls back to word starts, then to typos.
const EXACT = 3, PREFIX = 2, FUZZY = 1

// How well one typed word fits one word of a description at a given looseness.
function fit(tok: string, w: string, level: number): number {
  if (w === tok) return 3
  if (level <= PREFIX && tok.length >= 3 && w.startsWith(tok)) return 2.2
  if (level <= FUZZY && tok.length >= 4 && w.length >= 4 && oneOff(tok, w)) return 1.6
  return 0
}

function fieldFit(variant: string, ws: string[], level: number): number {
  // A phrase like "hold up" needs each of its words somewhere in the field.
  let worst = Infinity
  for (const part of variant.split(' ')) {
    let best = 0
    for (const w of ws) { const f = fit(part, w, level); if (f > best) best = f; if (best === 3) break }
    if (!best) return 0
    worst = Math.min(worst, best)
  }
  return worst
}

function tokenScore(x: Indexed, tok: string, level: number): number {
  const variants: [string, number, boolean][] = [[tok, 1, true], ...(SYN[tok] ?? []).map(v => [v, 0.8, false] as [string, number, boolean])]
  if (tok.length > 3 && tok.endsWith('s')) variants.push([tok.slice(0, -1), 0.95, true])
  if (tok.length > 4 && tok.endsWith('ing')) variants.push([tok.slice(0, -3), 0.9, true])
  let best = 0
  for (const [v, mult, own] of variants) {
    x.fields.forEach(([ws, weight], fi) => {
      // Shorthand stands for a feeling, so it only counts in the name, the "when" part and the mood,
      // not in the picture's description, where words like "serious" mean something else.
      if (!own && fi === 3) return
      const f = fieldFit(v, ws, level) * weight * mult
      if (f > best) best = f
    })
  }
  return best
}

function levelFor(tok: string): number {
  for (const level of [EXACT, PREFIX, FUZZY]) if (index.some(x => tokenScore(x, tok, level) > 0)) return level
  return FUZZY
}

let lastQuery = ''
let lastResult: { list: Sticker[]; loose: boolean } = { list: [], loose: false }

function search(q: string): { list: Sticker[]; loose: boolean } {
  let toks = words(q)
  const kept = toks.filter(t => !STOP.has(t))
  if (kept.length) toks = kept
  if (!toks.length) return { list: [], loose: false }
  const need = toks.length <= 2 ? toks.length : toks.length - 1
  const levels = toks.map(levelFor)
  const scored = index.map(x => {
    let hit = 0, sum = 0
    toks.forEach((t, k) => { const sc = tokenScore(x, t, levels[k] ?? FUZZY); if (sc > 0) { hit++; sum += sc } })
    return { x, hit, sum }
  }).filter(r => r.hit > 0)
  scored.sort((a, b) => b.hit - a.hit || b.sum - a.sum || a.x.i - b.x.i)
  const strict = scored.filter(r => r.hit >= need)
  if (strict.length) return { list: strict.map(r => r.x.s), loose: false }
  return { list: scored.slice(0, 48).map(r => r.x.s), loose: true }
}

const typeOk = (x: { blob: boolean }) => (x.blob ? showBlob : showMeme)

function matches(): { list: Sticker[]; loose: boolean } {
  const q = query.trim().toLowerCase()
  if (q) {
    if (index.length !== all.length) buildIndex()
    if (q !== lastQuery) { lastResult = search(q); lastQuery = q }
    return { list: lastResult.list.filter(s => typeOk({ blob: isBlob(s.cat) })), loose: lastResult.loose }
  }
  if (recentMode) {
    const byFile = new Map(all.map(s => [s.file, s]))
    return { list: recent.map(f => byFile.get(f)).filter((s): s is Sticker => !!s), loose: false }
  }
  return { list: index.filter(x => typeOk(x) && (mood === 'all' || x.mood === mood)).map(x => x.s), loose: false }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await load($)
    await loadPrefs($)
    if (recent.length > 0) recentMode = true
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
    const toTop = () => { void $.ui.scroll({ in: PANE, to: 'start' }).catch(() => {}) }

    if (all.length === 0) await load($)
    if (all.length === 0) return <Text dimColor>Couldn't read your sticker list. {loadError}</Text>
    await loadPrefs($)
    await loadThumbs($)

    // bodyColumns is the pane's own width; viewport.columns is the whole window.
    const paneCols = (e.props as any)?.bodyColumns ?? e.viewport?.columns
    const COLS = colsFor(paneCols)
    const pct = `${Math.floor(100 / COLS)}%`
    // Stack Send over Add when a cell is too narrow to hold both side by side.
    const stackButtons = paneCols ? paneCols / COLS < 24 : false
    const searching = query.trim() !== ''
    const { list: shown, loose } = matches()

    const perPage = COLS * PAGE_ROWS
    const pages = Math.max(1, Math.ceil(shown.length / perPage))
    if (page >= pages) page = pages - 1
    const onPage = shown.slice(page * perPage, page * perPage + perPage)

    const send = async (s: Sticker) => {
      await remember($, s.file)
      await $.prompt.submit({ text: `[sticker] ${s.file}`, asUser: true })
      redraw()
    }
    const add = (s: Sticker) => { pending = s.file; redraw() }
    const setQuery = (v: string) => { query = v; page = 0; redraw() }
    const pickMood = (m: string) => { mood = m; recentMode = false; query = ''; page = 0; redraw(); toTop() }
    const toggleType = async (which: 'blob' | 'meme') => {
      if (which === 'blob') showBlob = !showBlob; else showMeme = !showMeme
      // Both off would show nothing, so turning off the last one flips to the other.
      if (!showBlob && !showMeme) { if (which === 'blob') showMeme = true; else showBlob = true }
      recentMode = false; page = 0
      try { await $.store.set(TYPES_KEY, { blob: showBlob, meme: showMeme }) } catch {}
      redraw()
    }
    const goPage = (p: number) => { page = Math.max(0, Math.min(pages - 1, p)); redraw(); toTop() }

    const picture = (s: Sticker) => {
      const b64 = thumbs.get(s.file) ?? ''
      if (!Svg || !b64) return <Text dimColor>{s.name}</Text>
      return <Svg alt={s.name} width={SIZE} height={SIZE}
        source={`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><image href="data:image/webp;base64,${b64}" width="${SIZE}" height="${SIZE}" preserveAspectRatio="xMidYMid meet"/></svg>`} />
    }

    const cell = (s: Sticker) => (
      <Box key={`cell-${s.file}`} flexDirection="column" alignItems="center" flexGrow={1} flexShrink={1} width={pct} minWidth={0}>
        {picture(s)}
        <Box flexDirection={stackButtons ? 'column' : 'row'} alignItems="center" gap={stackButtons ? 0 : 1}>
          <Button key={`send-${s.file}`} label="Send" onPress={() => send(s)} />
          <Button key={`add-${s.file}`} label="Add" dimColor onPress={() => add(s)} />
        </Box>
      </Box>
    )

    const rows = Array.from({ length: Math.ceil(onPage.length / COLS) }, (_, r) => onPage.slice(r * COLS, r * COLS + COLS))

    // Only moods that hold stickers of the kinds switched on get a chip.
    const usedMoods = new Set(index.filter(typeOk).map(x => x.mood))
    const chips = MOODS.filter(([id]) => usedMoods.has(id))

    const pager = (where: string) => pages > 1 ? (
      <Box key={`pager-${where}`} flexDirection="row" alignItems="center" gap={1}>
        <Button key={`prev-${where}`} label="‹ Back" dimColor={page === 0} onPress={() => goPage(page - 1)} />
        <Text dimColor>Page {page + 1} of {pages}</Text>
        <Button key={`next-${where}`} label="More ›" dimColor={page >= pages - 1} onPress={() => goPage(page + 1)} />
      </Box>
    ) : null

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Input key="search" placeholder="Search: lol, sad cat, pizza, gn, side eye" value={query} submitLabel="search" autoFocus
              onInput={(v: string) => setQuery(v)}
              onSubmit={(v: string) => setQuery(v)} />
          </Box>
          {searching ? <Button key="clear-search" label="Clear" dimColor onPress={() => setQuery('')} /> : null}
        </Box>
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          <Button key="recent" label="Recent"
            {...(recentMode && !searching ? { variant: 'primary' } : { dimColor: true })}
            onPress={() => { recentMode = true; query = ''; page = 0; redraw() }} />
          <Button key="type-blob" label="Hamsters"
            {...(showBlob ? { variant: 'primary' } : { dimColor: true })}
            onPress={() => toggleType('blob')} />
          <Button key="type-meme" label="Memes"
            {...(showMeme ? { variant: 'primary' } : { dimColor: true })}
            onPress={() => toggleType('meme')} />
        </Box>
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {[['all', 'All'] as [string, string], ...chips.map(([id, label]) => [id, label] as [string, string])].map(([id, label]) => {
            const active = !searching && !recentMode && mood === id
            return <Button key={`mood-${id}`} label={label} dimColor={!active}
              {...(active ? { variant: 'secondary' } : {})}
              onPress={() => pickMood(id)} />
          })}
        </Box>
        {searching && shown.length > 0 && !loose && <Text dimColor>{shown.length} match{shown.length === 1 ? '' : 'es'}, best first</Text>}
        {searching && shown.length > 0 && loose && <Text dimColor>Nothing has all of "{query.trim()}", so here's the closest</Text>}
        {searching && shown.length === 0 && <Text dimColor>Nothing matches "{query.trim()}". Try a feeling like happy, tired or sus.</Text>}
        {!searching && recentMode && shown.length === 0 && <Text dimColor>Stickers you send show up here.</Text>}
        {rows.map((row, r) => (
          <Box key={`row-${r}`} flexDirection="row" gap={1}>
            {row.map(st => cell(st))}
            {Array.from({ length: COLS - row.length }, (_, k) => (
              <Box key={`pad-${r}-${k}`} flexGrow={1} flexShrink={1} width={pct} minWidth={0} />
            ))}
          </Box>
        ))}
        {pager('bottom')}
      </Box>
    )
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
