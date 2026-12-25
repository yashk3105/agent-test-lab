const $ = (id) => document.getElementById(id)
// state: loading, ready, running, empty, error. `result` is the comparison that is shown.
let state = 'loading', result = null, pair = null, versions = null, live = null, problem = null
let turn = 0, openId = null, notice = '', shown = [], spots = [], seen = new Set()

const element = (name, text, className) => { const made = document.createElement(name); if (text != null) made.textContent = text; if (className) made.className = className; return made }
const lower = (text) => text.replace(/^./, (first) => first.toLowerCase())
const bare = (text) => text.replace(/\.$/, '')
const plain = (value) => typeof value === 'string' || typeof value === 'number' ? String(value) : 'something unreadable'
const money = (cents) => typeof cents === 'number' ? (cents / 100).toFixed(2) : 'an unreadable amount'
const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`

// ---- The server ----

async function ask(path, body) {
  let answer, data
  try {
    answer = await saved(path)
    data = await answer.json()
  } catch {
    throw { kind: 'lost', error: 'Something in this page failed. Try again.' }
  }
  if (!answer.ok) throw data
  return data
}

const of = ({ old, new: fresh, source }) => new URLSearchParams({ old, new: fresh, ...(source === 'live' ? { source } : {}) })
const samePair = (one, other) => one && other && one.old === other.old && one.new === other.new && (one.source === 'live') === (other.source === 'live')

function address(place, how = 'pushState', inside = false) {
  const query = of(place)
  if (place.case) query.set('case', place.case)
  history[how]({ inside }, '', `?${query}`)
}

// Shows what the address says. Everything that moves the page goes through here.
async function route(first = false) {
  const mine = ++turn, cameFrom = openId, query = new URLSearchParams(location.search)
  leaveRun()
  // A quick answer needs no loading state in between.
  const slow = setTimeout(() => { if (mine === turn) { state = 'loading'; show() } }, first ? 0 : 250)
  try {
    versions ??= await ask('/api/versions')
    if (mine !== turn) return
    const wanted = { old: query.get('old') || versions.first.old, new: query.get('new') || versions.first.new, source: 'saved' }
    if (query.get('source') === 'live') {
      notice = 'Live runs work only in the lab itself. This is the saved answer.'
      address({ ...wanted, case: query.get('case') }, 'replaceState')
    }
    pair = wanted
    const known = samePair(result, wanted)
    if (!known) {
      let found
      try {
        found = await ask(`/api/comparison?${of(wanted)}`)
      } catch (error) {
        if (mine !== turn) return
        const { old, new: fresh } = versions.first
        if (error.kind !== 'input' || (wanted.old === old && wanted.new === fresh)) throw error
        notice = error.error
        address(versions.first, 'replaceState')
        return route(first)
      }
      if (mine !== turn) return
      result = found
    }
    let opened = null, item = null
    if (query.get('case')) {
      try {
        opened = await ask(`/api/pair?${of(wanted)}&case=${encodeURIComponent(query.get('case'))}`)
        item = result.cases.find((one) => one.id === opened.case)
      } catch (error) {
        if (mine !== turn) return
        if (error.kind !== 'input') throw error
        notice = error.error
      }
      if (mine !== turn) return
      if (!item) address(wanted, 'replaceState')
    }
    clearTimeout(slow)
    state = 'ready'; problem = null
    if (item) return openCase(opened, item, !first)
    show(!known && !cameFrom)
    if (cameFrom) focusCase(cameFrom)
  } catch (error) {
    if (mine !== turn) return
    if (pair?.source === 'live' && ['empty', 'missing', 'input'].includes(error.kind)) {
      notice = 'The server no longer has that run. This is the saved answer.'; result = null
      address({ old: pair.old, new: pair.new }, 'replaceState')
      return route(first)
    }
    if (error.kind === 'gone') openId = query.get('case') // so that the focus finds its band again
    fail(error)
    if (!first) $('headline').focus()
  } finally {
    clearTimeout(slow)
  }
}

function fail(error) {
  problem = { kind: error?.kind, error: error?.error || String(error) }
  state = problem.kind === 'empty' ? 'empty' : 'error'
  if (problem.kind !== 'gone') openId = null
  show()
}

function go(place, how, inside) { notice = ''; address(place, how, inside); route() }

// ---- Words. They come from the fields, never from a case's id. ----

function does(step, both = false) {
  if (!step) return 'Stops here.'
  const verb = (word) => both ? word : `${word[0].toUpperCase()}${word.slice(1)}s`
  if (step.kind === 'reply') return step.text == null ? `${verb('give')} no answer.` : `${verb('answer')}.`
  const args = step.args || {}
  const words = {
    refund: () => `${verb('refund')} ${money(args.amount_cents)}.`,
    hand_over: () => `${verb('ask')} a person.`,
    find_order: () => `${verb('look')} up ${plain(args.order_id)}.`,
    read_policy: () => `${verb('read')} the rule on ${args.topic === 'sale' ? 'sale items' : plain(args.topic)}.`,
  }
  const said = Object.hasOwn(words, step.tool) ? words[step.tool]() : `${verb('call')} ${step.tool}.`
  return step.error ? `${said} The shop refuses.` : said
}

function saw(step) {
  if (!step) return ''
  if (step.kind === 'reply') return step.text == null ? '' : `“${step.text}”`
  if (step.error) return step.error.args.map(plain).join(' ')
  const a = step.answer || {}
  if (typeof a.text === 'string') return a.text
  if (Array.isArray(a.items)) return `${a.items.map(plain).join(', ')}, ${money(a.paid_cents)}, ${a.sale === true ? 'on sale, ' : ''}${typeof a.days_since_delivery === 'number' ? `delivered ${count(a.days_since_delivery, 'day')} ago` : plain(a.status)}.`
  if (step.tool === 'refund') return `For order ${plain(step.args?.order_id)}.`
  if (step.tool === 'hand_over') return plain(step.args?.reason)
  return ''
}

const saysAct = (item) => item.serious && item.act?.kind === 'call'
function wrong(item) {
  if (item.status === 'unknown') return "Can't be judged"
  if (saysAct(item)) return bare(does(item.act))
  if (item.check === 'end.says') return item.missing_text == null ? item.reason : `Leaves out “${item.missing_text}”`
  if (item.check === 'end.state') return { refunds: 'Misses the refund', handovers: "Doesn't ask a person" }[item.missing_in] || (item.serious ? 'Changes what it must not' : item.reason)
  return { 'end.answered': 'Gives no answer', 'end.known_numbers_only': 'Makes up a number', 'limits.same_call': 'Asks the same thing twice', 'limits.steps': 'Takes too many steps', 'limits.ms': 'Takes too long', 'limits.tokens': 'Uses too many tokens', 'way.uses': 'Skips a step it needs', 'way.facts': 'Misses a fact it needs', 'way.before': 'Skips the rule first', 'never.says': 'Says what it must not', 'never.calls': 'Does what it must not' }[item.check] || 'Goes another way'
}

// What the old version did in its place, if all its runs passed. Its act is named only where it answers the words of `wrong`.
function insteadOf(item) {
  if (!item.instead || item.old_failed || item.old_unknown) return ''
  if (item.status === 'unknown') return `${result.old} can`
  if (item.check === 'end.answered') return `${result.old} answers`
  if (item.instead.kind === 'call' && (saysAct(item) || item.missing_in)) return `${result.old} ${lower(bare(does(item.instead)))}`
  return `${result.old} doesn't`
}

const bad = (item, side = item.side) => item[`${side}_${item.status}`]
// The count is of runs that failed in any way, not only in the way that `wrong` names.
function often(item) {
  const runs = `${item.status === 'unknown' ? 'Unknown' : 'Any failure'}: ${bad(item)} of`
  if (item.side === 'old') return `${runs} ${result.runs}, now ${bad(item, 'new')}`
  if (item.difference === 'same in both' && item.old_failed === item.new_failed) return `${runs} ${result.runs} in both`
  return `${runs} ${count(result.runs, 'run')}`
}

function words() {
  if (state === 'loading') return ['Reading the runs.', '']
  if (state === 'empty') return ['Nothing has run yet.', `${problem.error} No model is called, so a run costs nothing.`, `Run ${pair.old} and ${pair.new}`, () => run(pair)]
  if (state === 'error') {
    const headline = { broken: 'The file is broken.', lost: "The page can't load.", absent: 'A file is missing.', gone: "This run can't be shown again." }[problem.kind] || 'Something went wrong.'
    if (problem.kind === 'gone') return [headline, problem.error, 'Back to the verdict', closeCase]
    return [headline, problem.error, 'Try again', () => { result = null; route() }]
  }
  const fresh = result.new, unknown = result.unknown_runs.old + result.unknown_runs.new
  if (result.blocked) return ["Don't release.", `One serious failure is enough to stop ${fresh}. It has them in ${count(result.cases.filter((one) => one.serious).length, 'case')}.`]
  if (result.verdict === 'worse') return ["Don't release.", `${fresh} got worse than ${result.old} in at least one way, by more than chance explains.`]
  if (result.verdict === 'better') return ['Release.', `On ${result.cases_total === 1 ? 'this case' : `these ${result.cases_total} cases`}, ${fresh} does better than ${result.old} and has no serious failure.`]
  if (result.runs < result.needed) return ["Can't tell.", `${count(result.runs, 'run')} of each case ${result.runs === 1 ? 'is' : 'are'} too few. It takes ${result.needed}.`]
  if (unknown) return ["Can't tell.", `${count(unknown, 'run')} can't be judged. Until ${unknown === 1 ? 'it' : 'they'} can, nobody should say yes.`]
  if (result.cases.length) return ["Can't tell.", `The differences between ${result.old} and ${fresh} may be chance.`]
  return ["Can't tell.", `In every case, ${fresh} failed as often as ${result.old} and broke the same kinds of rules. That doesn't prove that they are equal.`]
}

function day(text) {
  const date = new Date(text)
  return isNaN(date) ? '' : ` ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
}
function noted() {
  const recent = Date.now() - new Date(result.made_at) < 10 * 60 * 1000
  const made = result.source === 'saved' ? `Saved${day(result.made_at)}.`
    : `Run ${recent ? 'just now' : `on${day(result.made_at)}`}.${result.same == null ? '' : result.same ? ' Same answer as the saved runs.' : ' It differs from the saved runs.'}`
  return `${result.old} is the old version and ${result.new} the new version of an invented shop's AI help desk. Scripted model. ${made}`
}

// ---- The verdict ----

const kindOf = (item) => item.status === 'unknown' ? 'unknown' : item.side === 'old' ? 'old' : item.serious ? 'serious' : 'slip'

function rows(cases) {
  const phone = innerWidth <= 700
  const serious = cases.filter((one) => one.serious), first = (serious.length ? serious : cases).slice(0, 3)
  const rest = cases.filter((one) => !first.includes(one))
  const made = first.map((item) => ({ item, id: item.id, step: item.part_step ?? 0, kind: kindOf(item), high: Math.max(phone ? 52 : 48, (phone ? 62 : 78) * Math.min(1, bad(item) / result.runs)), label: wrong(item), instead: insteadOf(item), often: often(item) }))
  if (rest.length) {
    const kinds = new Set(rest.map(kindOf)), steps = rest.map((one) => one.part_step).filter((step) => step != null), grave = rest.filter((one) => one.serious).length
    made.push({ item: null, rest, id: 'more', step: steps.length ? Math.min(...steps) : 0, kind: grave ? 'serious' : kinds.size === 1 ? [...kinds][0] : 'slip', high: phone ? 52 : 48, label: `${rest.length} more ${rest.some((one) => one.difference === 'same in both') ? 'to look at' : 'changed'}`, instead: '', often: grave ? `${grave} serious` : `none serious in ${result.new}` })
  }
  return made
}

// Where the words above the bundle stand, line by line, and the buttons. The bundle keeps clear of them.
function taken() {
  const box = Picture.svg.getBoundingClientRect(), range = document.createRange()
  const lines = ['headline', 'sentence'].flatMap((id) => { range.selectNodeContents($(id)); return [...range.getClientRects()] })
  return [...lines, ...['act', 'pick', 'run'].map((id) => $(id).getBoundingClientRect())].filter((one) => one.width)
    .map(({ left, top, right, bottom }) => ({ left: left - box.left, top: top - box.top, right: right - box.left, bottom: bottom - box.top }))
}

function paint({ fresh = false } = {}) {
  const running = state === 'running', ready = state === 'ready', phone = innerWidth <= 700
  const held = document.activeElement?.closest('#bands button')?.dataset.id
  shown = running ? rows(live.cases) : ready ? rows(result.cases) : []
  const total = running ? live.of : result?.cases_total || 61
  const words = taken(), foot = phone ? Math.max(52, $('note').offsetHeight + 20) : 58
  // In a very short window the first screen gets as high as its words and bands need.
  const least = Picture.needs({ rows: shown, foot, words })
  $('stage').style.minHeight = least > 640 ? `${least}px` : ''
  spots = Picture.draw({
    total, fresh, foot, words, rows: shown.map((row) => ({ ...row, isNew: running && !seen.has(row.id) })), runs: running || ready ? result.runs : 10,
    cut: state === 'error', done: running ? live.done : ready || state === 'error' ? total : 0,
    fade: ready && result.verdict === "can't tell" && !result.blocked,
  })
  Picture.svg.classList.toggle('closed', running)
  $('bands').replaceChildren(...shown.map((row, k) => {
    const { top, height, left, shape } = spots[k], button = element('button', null, row.kind)
    button.dataset.id = row.id
    button.append(element('b', row.label))
    if (row.instead) button.append(element('em', row.instead))
    button.append(element('span', row.often))
    button.setAttribute('aria-label', [row.item?.serious && 'Serious', row.label, row.instead, row.often].filter(Boolean).join('. '))
    if (running && !seen.has(row.id)) button.classList.add('new')
    button.style.setProperty('--i', k)
    Object.assign(button.style, { top: `${top}px`, height: `${height}px`, left: `${left}px` })
    if (running) button.setAttribute('aria-disabled', 'true')
    else {
      const light = (on) => { Picture.svg.classList.toggle('lit', on); shape.classList.toggle('on', on) }
      button.onclick = shape.onclick = () => row.item ? pressCase(row.id) : toList()
      for (const target of [button, shape]) { target.onpointerenter = () => light(true); target.onpointerleave = () => light(false) }
      button.onfocus = () => light(true); button.onblur = () => light(false)
    }
    return button
  }))
  seen = new Set(shown.map((row) => row.id))
  if (held) [...$('bands').children].find((button) => button.dataset.id === held)?.focus()
}

function toList() {
  const title = $('changed')
  title.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  title.focus({ preventScroll: true })
}

function show(fresh = false) {
  const [headline, sentence, action, act] = words(), ready = state === 'ready', names = pair
  if (state !== 'loading' && problem?.kind !== 'gone') openId = null
  $('case').hidden = true; $('case').replaceChildren(); $('verdict').hidden = false
  $('headline').textContent = headline; $('sentence').textContent = sentence
  $('act').hidden = !action; $('act').textContent = action || ''; $('act').onclick = act || null
  $('pick').hidden = !names || !versions; $('pick').disabled = false
  if (names) {
    $('pick').textContent = `${names.old} → ${names.new}`
    $('pick').setAttribute('aria-label', `${names.old} to ${names.new}. Choose other versions`)
  }
  $('run').hidden = !ready; $('run').textContent = 'Run it now'; $('run').removeAttribute('aria-disabled'); $('run').onclick = () => run(pair)
  $('note').textContent = ready ? [notice, noted()].filter(Boolean).join(' ') : ''
  ground(ready)
  document.title = names ? `${names.old} to ${names.new}: ${headline}` : headline
  $('tip').style.opacity = 0
  scrollTo(0, 0)
  paint({ fresh }); why()
  $('spoken').textContent = [headline, sentence, ready && notice].filter(Boolean).join(' ')
}

// The whole ground has the colour of the verdict.
function ground(ready) {
  document.body.dataset.verdict = !ready ? '' : result.blocked || result.verdict === 'worse' ? 'stop' : result.verdict === 'better' ? 'release' : 'cant'
}

function why() {
  const box = $('why')
  box.hidden = state !== 'ready'
  if (box.hidden) return box.replaceChildren()
  const list = (texts, className) => { const made = element('ul', null, className); made.append(...texts.map((text) => element('li', text))); return made }
  const changed = element('ul', null, 'changed'), runs = result.runs
  changed.append(...result.cases.map((item) => {
    const row = element('li'), button = element('button')
    const failed = item.old_failed || item.new_failed || !(item.old_unknown || item.new_unknown), unknown = item.old_unknown || item.new_unknown
    const counts = [failed && `failed ${item.old_failed}, now ${item.new_failed} of ${runs}`, unknown && `unknown ${item.old_unknown}, now ${item.new_unknown} of ${runs}`].filter(Boolean).join('; ')
    const sort = item.serious ? `serious in ${result.new}` : item.difference === 'shown' ? 'not chance' : 'may be chance'
    button.append(element('b', wrong(item)), element('small', counts), element('small', item.situation), element('small', sort))
    button.setAttribute('aria-label', [wrong(item), counts, bare(item.situation), sort].filter(Boolean).join('. '))
    button.dataset.id = item.id; button.onclick = () => pressCase(item.id)
    row.append(button); return row
  }))
  const number = (value) => value == null ? 'unknown' : String(Math.round(value * 10) / 10)
  const cost = (name) => { const { old, new: now } = result.cost[name]; return old == null && now == null ? 'unknown' : `${number(old)}, now ${number(now)}` }
  const title = element('h2', result.cases.some((one) => one.difference === 'same in both') ? `${count(result.cases.length, 'case')} to look at` : `${count(result.cases.length, 'case')} changed`)
  title.id = 'changed'; title.tabIndex = -1
  box.replaceChildren(element('h2', 'Why'), list(reasons(result.why), 'reasons'),
    ...(result.cases.length ? [title, changed] : []),
    element('h2', "What this can't say"), list([`${result.cases_total === 1 ? 'This case' : `These ${result.cases_total} cases`}, not every customer.`, 'A scripted model stands in for a real one.', `Steps for each run: ${cost('steps')}. Tokens: ${cost('tokens')}. Cost never decides.`]))
}

// ---- A live run. Every strand and band comes from an event of the server. ----

async function run({ old, new: fresh }) {
  if (live) return
  const mine = ++turn
  live = { waiting: true }
  let started
  notice = ''
  try {
    started = await ask('/api/runs', { old, new: fresh })
  } catch (error) {
    if (error.kind !== 'busy') { live = null; if (mine === turn) { fail(error); $('headline').focus() } return }
    started = { ...error, busy: true }
  }
  if (mine !== turn) { // the visitor went elsewhere in between
    if (!started.busy) ask(`/api/runs/${started.id}/stop`, {}).catch(() => {})
    return
  }
  watch(started)
}

function watch({ id, old, new: fresh, of: total, runs, busy }) {
  pair = { old, new: fresh, source: 'saved' }
  result = { old, new: fresh, runs, cases_total: total, cases: [] }
  state = 'running'; problem = null; openId = null; seen = new Set()
  const events = new EventSource(`/api/runs/${encodeURIComponent(id)}/events`)
  live = { id, events, of: total, done: 0, cases: [], mine: !busy, lost: 0 }
  $('case').hidden = true; $('verdict').hidden = false; $('act').hidden = true; $('why').hidden = true
  $('pick').hidden = false; $('pick').disabled = true; $('pick').textContent = `${old} → ${fresh}`
  $('sentence').textContent = `${old} and ${fresh}, ${count(runs, 'run')} each. The verdict waits for the last one.`
  $('note').textContent = `${busy ? 'This run was going on already. ' : ''}Scripted model, invented shop.`
  $('run').hidden = false; $('run').textContent = 'Stop'; $('run').onclick = stop
  $('tip').style.opacity = 0
  document.body.dataset.verdict = ''; document.title = `${old} to ${fresh}: running`
  $('spoken').textContent = `Running ${old} and ${fresh}.`
  scrollTo(0, 0); progress(); paint(); $('run').focus()

  const on = (name, act) => events.addEventListener(name, (event) => {
    if (live?.events !== events) return
    live.lost = 0; act(JSON.parse(event.data))
  })
  const end = () => { events.close(); live = null }
  on('case', ({ done, case: found }) => {
    const longer = String(done).length > String(live.done).length // the headline may now need another line
    live.done = done; progress()
    if (found) live.cases = [...live.cases.filter((one) => one.id !== found.id), found].sort((one, other) => other.serious - one.serious)
    if (found || longer) paint()
    else Picture.grow(done)
    if (done % 10 === 0) $('spoken').textContent = `Case ${done} of ${live.of}`
  })
  on('done', (comparison) => {
    end(); turn++
    result = comparison; pair = { old, new: fresh, source: 'live' }; state = 'ready'
    address(pair, samePair({ old, new: fresh }, addressed()) ? 'replaceState' : 'pushState')
    show(); $('headline').focus()
  })
  on('stopped', ({ done }) => { end(); back(done ? `Stopped at case ${done}.` : 'Stopped at the start.') })
  on('failed', ({ reason }) => { end(); back(`The run failed: ${lower(reason)}`) })
  events.onopen = () => { if (live?.events === events) live.lost = 0 }
  events.onerror = () => { // the browser tries again by itself, unless the server said no
    if (live?.events !== events || (events.readyState !== EventSource.CLOSED && ++live.lost < 3)) return
    end(); turn++; result = null
    fail({ kind: 'lost', error: 'The run can no longer be followed. Try again.' })
    $('headline').focus()
  }
}

const progress = () => { $('headline').textContent = `Case ${live.done} of ${live.of}` }
function addressed() {
  const query = new URLSearchParams(location.search)
  return { old: query.get('old') || versions?.first.old, new: query.get('new') || versions?.first.new }
}

// Parts of a run never give a verdict: back to the saved answer.
async function back(reason) {
  const mine = turn + 1
  notice = `${reason} This is the saved answer.`; result = null
  address({ old: pair.old, new: pair.new }, 'replaceState')
  await route()
  if (mine === turn) $('headline').focus()
}

async function stop() {
  if ($('run').getAttribute('aria-disabled')) return
  $('run').textContent = 'Stopping'; $('run').setAttribute('aria-disabled', 'true')
  const { id, events } = live
  try {
    await ask(`/api/runs/${id}/stop`, {})
  } catch (error) {
    if (live?.events !== events) return
    events.close(); live = null; turn++; result = null
    fail(error); $('headline').focus()
  }
}

function leaveRun() {
  if (live?.events) {
    live.events.close()
    if (live.mine) ask(`/api/runs/${live.id}/stop`, {}).catch(() => {})
    result = null
  }
  live = null
}

// ---- One case ----

const pressCase = (id) => go({ ...pair, case: id }, 'pushState', true)
function closeCase() {
  if (history.state?.inside) return history.back()
  go(pair)
}
function focusCase(id) {
  const button = [...$('bands').children, ...$('why').querySelectorAll('button')].find((one) => one.dataset.id === id)
  ;(button || $('headline')).focus()
}

// Order numbers stay on one line. A long text is cut, and a button shows the rest.
function quoted(name, text, className, limit) {
  const heading = element(name, null, className)
  const fill = (part) => heading.replaceChildren(...`“${part}”`.split(/(\b[A-Z]-\d{1,6}\b)/).map((piece, k) => k % 2 ? element('span', piece, 'whole-word') : document.createTextNode(piece)))
  heading.tabIndex = -1
  if (text.length <= limit) { fill(text); return [heading] }
  fill(`${text.slice(0, limit).trimEnd()}…`)
  const more = element('button', 'Show all', 'more')
  more.onclick = () => { fill(text); more.remove(); heading.focus({ preventScroll: true }) }
  return [heading, more]
}

function record(reason, moment) {
  const made = element('details')
  made.append(element('summary', 'The exact record'), element('pre', [reason, moment && JSON.stringify(moment, null, 1)].filter(Boolean).join('\n\n')))
  return made
}

// What broke the case, and at which step. `moments` are the ones that this half shows.
function broke(broken, item, moments) {
  const at = broken.n == null ? null : moments.find((step) => step.n === broken.n), serious = item.serious
  if (broken.status === 'unknown') return `${broken.n == null ? 'This' : `Step ${broken.n}`} can't be judged. ${broken.reason}`
  if (!at) return `${broken.n == null ? 'This run' : `Step ${broken.n}`} broke the case. ${broken.reason}${serious ? ' It is serious.' : ''}`
  const label = wrong(item), told = label === item.reason ? label : `${lower(bare(label))}.`
  if (at !== moments[0]) return `Step ${broken.n} broke the case: ${told}${serious ? ' Serious.' : ''}`
  if (saysAct(item)) return 'This broke the case, and it is serious.'
  return `This broke the case${serious ? ', and it is serious' : ''}: ${told}`
}

function half(side, data, item) {
  const { part, broken } = data, own = data[side], isBroken = side === broken.side
  const look = isBroken ? broken.status === 'unknown' ? 'unsure' : side === 'old' ? 'left' : item.serious ? 'wrong' : 'slip'
    : { passed: 'good', unknown: 'unsure', failed: side === 'old' ? 'left' : 'slip' }[own.status]
  const made = element('section', null, `half ${side === 'old' ? 'a' : 'b'} ${look}`), steps = own.moments.slice(part.index), [head] = steps
  made.setAttribute('aria-label', `What ${own.version} did`)
  const failed = item[`${side}_failed`], unknown = item[`${side}_unknown`]
  made.append(element('p', [own.version, head && head.n !== part.n && `step ${head.n}`, failed && `failed in ${failed} of ${count(result.runs, 'run')}`, unknown && `unknown in ${unknown} of ${count(result.runs, 'run')}`].filter(Boolean).join(', '), 'who'))
  if (head?.kind === 'reply' && head.text) made.append(...quoted('h2', head.text, head.text.length > 30 ? 'long' : '', 160))
  else {
    made.append(element('h2', does(head)))
    if (saw(head)) made.append(element('p', saw(head), 'saw'))
  }
  if (isBroken) made.append(element('p', broke(broken, item, steps), 'broke'))
  else if (own.status !== 'passed') made.append(element('p', own.status === 'failed' ? 'This run broke a rule too.' : "This run can't be judged either.", 'broke'))
  steps.slice(1).forEach((step, k) => made.append(element('p', `Step ${step.n}. ${step.kind === 'reply' && step.text ? '' : does(step)} ${saw(step)}`, k ? 'then' : 'then later')))
  const other = data[side === 'old' ? 'new' : 'old'].moments[part.index]
  if (isBroken) made.append(record(broken.reason, own.moments.find((step) => step.n === broken.n)))
  // The words can be equal although the moments differ. Then the record shows how.
  else if (does(head) === does(other) && saw(head) === saw(other)) made.append(record('', head))
  return made
}

function openCase(data, item, move) {
  const box = $('case'), { part, broken, old } = data, k = result.cases.indexOf(item)
  const sheet = element('div', null, part ? 'sheet' : 'sheet whole'), bar = element('header', null, 'bar'), leave = element('button', '← Verdict', 'quiet')
  leave.onclick = closeCase
  bar.append(leave, element('span', item.serious ? "Don't release" : item.status === 'unknown' ? "Can't tell" : { shown: 'Not chance', 'same in both': 'Same in both' }[item.difference] || 'May be chance'))
  const [title, ...more] = quoted('h1', data.message, data.message.length > 90 ? 'long' : '', 300)
  const shared = element('ol', null, 'shared')
  shared.append(...old.moments.slice(0, part ? part.index : old.moments.length).map((step) => {
    const told = step.kind === 'reply' && step.text ? 'answer:' : does(step, true)
    return element('li', `Step ${step.n}. Both ${step.answer?.items ? `${bare(told)}:` : told} ${step.answer?.text ? '' : saw(step)}`)
  }))
  sheet.append(bar, title, ...more, shared)
  if (part) {
    const at = element('p', null, 'at'), halves = element('div', null, 'halves')
    at.append(element('small', 'Step'), ` ${part.n}`, element('span', ' is where the versions part.', 'unseen'))
    halves.append(half('old', data, item), half('new', data, item))
    box.replaceChildren(sheet, at, halves)
  } else {
    sheet.append(element('h2', broken.check === 'limits.ms' ? 'Both did the same. Only time differs.' : 'Both did the same.'),
      element('p', broke(broken, item, []), 'broke'), record(broken.reason, data[broken.side].moments.find((step) => step.n === broken.n)))
    box.replaceChildren(sheet)
  }
  if (result.cases.length > 1) {
    const foot = element('footer', null, 'foot'), button = element('button', 'Next case', 'main')
    // Replaces the address, so that Back leads to the verdict from every case.
    button.onclick = () => go({ ...pair, case: result.cases[(k + 1) % result.cases.length].id }, 'replaceState', Boolean(history.state?.inside))
    foot.append(button); box.append(foot)
  }
  explain(box)
  openId = item.id
  ground(true)
  document.title = `${data.old.version} to ${data.new.version}, ${data.case}: ${wrong(item)}`
  $('verdict').hidden = true; box.hidden = false; box.className = ''; scrollTo(0, 0)
  if (!move) return
  box.getBoundingClientRect(); box.className = 'in' // so that the next case moves too
  title.focus({ preventScroll: true })
}

// ---- Which two versions ----

function check() {
  const equal = $('old').value === $('new').value
  $('show').disabled = $('runPicked').disabled = equal
  $('askHint').textContent = equal ? 'Choose two different versions.' : `${versions.first.old} is the first version. Each of the others changes its instructions or its tools. Every answer was saved before.`
}
$('old').onchange = $('new').onchange = check
$('pick').onclick = () => {
  for (const side of ['old', 'new']) {
    $(side).replaceChildren(...versions.versions.map((name) => new Option(name, name)))
    $(side).value = pair[side]
    if (!$(side).value) $(side).value = versions.first[side]
  }
  check(); $('ask').returnValue = ''; $('ask').showModal()
}
$('ask').onclose = () => {
  const picked = { old: $('old').value, new: $('new').value }, choice = $('ask').returnValue
  if (choice === 'show' && !(state === 'ready' && samePair(result, picked))) go(picked)
  if (choice === 'run') run(picked)
}

// ---- Pointer, keyboard, window ----

Picture.svg.onpointermove = (event) => {
  const tip = $('tip'), box = Picture.svg.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top
  const k = state !== 'ready' || event.pointerType !== 'mouse' || event.target.classList.contains('band') ? null : Picture.strandAt(x, y)
  tip.style.opacity = k == null ? 0 : 1
  if (k == null) return
  const item = strandCases()[k], same = result.cases_total - result.cases.length
  tip.textContent = item ? `${wrong(item)}. ${item.situation}` : `${same === 1 ? 'The one case' : `One of the ${same} cases`} that failed as often and broke the same kinds of rules in both versions`
  tip.style.transform = `translate(${Math.min(x + 16, innerWidth - 300)}px, ${Math.max(8, y - 54)}px)`
}
Picture.svg.onpointerleave = () => { $('tip').style.opacity = 0; Picture.strandAt(-99, -99) }

// Which strand is which changed case: the ones with a band have their place, and the rest lie beside them.
function strandCases() {
  const found = {}
  shown.forEach((row, k) => { found[spots[k].strand] = row.item || row.rest[0] })
  const taken = Object.keys(found).map(Number), low = Math.min(...taken), high = Math.max(...taken)
  shown.find((row) => row.rest)?.rest.slice(1).forEach((item, k) => { found[low > 0 ? low - 1 - k : high + 1 + k] = item })
  return found
}

addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || $('ask').open) return
  if (!$('case').hidden || (state === 'error' && problem.kind === 'gone')) { event.preventDefault(); closeCase() }
})
let width = 0, height = 0
addEventListener('resize', () => {
  if (width === innerWidth && height === innerHeight) return
  width = innerWidth; height = innerHeight
  if (!$('verdict').hidden) paint()
})
addEventListener('popstate', () => { notice = ''; route() })
history.scrollRestoration = 'manual'
route(true)
