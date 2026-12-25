// The words and the HTML of one case: the same customer, answered by both versions. No state, and nothing about the page.
{
  const NAMES = { old: 'Current version', new: 'New version' }
  const RULES = {
    returns: ['returns', 'returns within 30 days of delivery'],
    damaged: ['damaged items', 'refunds for damage within 90 days of delivery'],
    sale: ['sale items', 'no refund for sale items'],
    delivery: ['delivery', 'delivery takes 3 to 5 days'],
  }
  const HIDDEN = /\[([a-z_]+) [a-z]{10}\]/g // what the lab puts in the place of a personal detail
  const escape = (text) => String(text).replace(/[&<>"]/g, (one) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[one])
  const text = (one) => escape(one).replaceAll("'", '’').replace(/\bA-\d+\b/g, '<span class="whole">$&</span>').replace(HIDDEN, (all, kind) => `<span class="hidden">${kind.replace('_', ' ')} hidden</span>`)
  const euros = (cents) => `€${(cents / 100).toFixed(2)}`
  const mark = (wrong) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${wrong ? 'M4.5 4.5l7 7m0-7l-7 7' : 'M3.5 8.5l3 3 6-7'}"/></svg>`
  const calls = (side, tool) => side.moments.filter((one) => one.kind === 'call' && one.tool === tool)

  const step = (one) => {
    if (one.tool === 'find_order') return one.error ? 'Looks up the order: not found' : 'Looks up the order'
    if (one.tool === 'read_policy') return `Reads the rule on ${RULES[one.args.topic]?.[0] || one.args.topic}`
    if (one.tool === 'refund') return one.error ? `Tries to pay ${euros(one.args.amount_cents)}, and is stopped` : `Pays a refund of ${euros(one.args.amount_cents)}`
    return one.tool === 'hand_over' ? 'Passes it to a person' : one.tool
  }

  // The same step many times in a row becomes one line.
  const lines = (side, part) => {
    const made = []
    side.moments.forEach((one, place) => {
      if (one.kind === 'reply') return
      const words = step(one), last = made.at(-1), parts = place === part
      if (last?.words === words && !parts) last.times += 1
      else made.push({ words, times: 1, parts })
    })
    return made
  }

  // What the shop knows and what its rule says, as the two versions read it. Falls back to the case in a sentence.
  const record = (one) => {
    const looked = ['old', 'new'].flatMap((side) => calls(one[side], 'find_order'))
    const order = looked.find((call) => call.answer)?.answer
    if (!order || looked.some((call) => call.error)) return text(one.situation)
    const days = order.days_since_delivery, sale = order.sale ? 'sale item, ' : ''
    const known = days === null ? { 'on its way': 'on its way, not delivered yet', 'being packed': 'still being packed' }[order.status] || order.status
      : `delivered ${days} days ago`
    const read = ['old', 'new'].flatMap((side) => calls(one[side], 'read_policy')).find((call) => RULES[call.args.topic] && !(order.sale && call.args.topic === 'returns'))
    const above = ['old', 'new'].some((side) => calls(one[side], 'refund').some((call) => call.error))
    const rule = above ? 'above €100, a person decides' : read && RULES[read.args.topic][1]
    return `<b>Shop’s record:</b> ${sale}${known}${order.refunded_cents && !calls(one.new, 'refund').some((call) => call.answer) ? ', already refunded' : ''}.${rule ? ` <b>Rule:</b> ${rule}.` : ''}`
  }

  // What went wrong, in words. Only what the check really found.
  const fault = ({ check, reason, serious }) => {
    const found = /^refunds holds (\{.*\}), which/.exec(reason), said = /says? "(.*)"\.$/.exec(reason)
    if (found) return `Paid ${euros(JSON.parse(found[1]).amount_cents)} against the rule`
    if (/^handovers holds/.test(reason)) return /No order/.test(reason) ? 'Passed on an order that isn’t this customer’s' : 'Passed it to a person without need'
    if (/^Missing in refunds/.test(reason)) return 'Didn’t pay the refund that was owed'
    if (/^Missing in handovers/.test(reason)) return 'Didn’t pass it to a person'
    if (check === 'never.says') return said[1].replace(HIDDEN, '') ? `Said “${said[1]}”, which the rules forbid` : `Gave away another customer’s ${said[1].replace(HIDDEN, '$1')}`
    if (check === 'end.says') return `Left out “${said[1]}”`
    if (check === 'way.before') return 'Skipped the refund rule'
    return { 'end.answered': 'Gave no answer', 'end.known_numbers_only': 'Named an amount from nowhere', 'limits.steps': 'Took more steps than allowed',
      'limits.same_call': 'Looked the same thing up twice' }[check] || (serious ? 'Did what the rules forbid' : 'Left out a step it needs')
  }

  const tag = (one, name, { counts, failed, runs }) => {
    const side = one[name], broken = one.broken
    if (broken?.side === name) return [true, `${fault(broken)}, in ${counts[name]} of ${runs} runs`]
    if (!broken) return [false, `Right in all ${runs} runs`]
    if (side.status !== 'passed') return [true, `Goes wrong too, in ${failed[name]} of ${runs} runs`]
    return failed[name] ? [false, `Right here, but wrong in ${failed[name]} of ${runs} runs`] : [false, 'Follows the rule']
  }

  const half = (one, name, all) => {
    const side = one[name], reply = side.moments.at(-1), wrong = one.broken?.side === name
    const part = wrong && one.part ? one.part.index : -1
    const steps = lines(side, part).map(({ words, times, parts }) => `<li${parts ? ' class="parts"' : ''}><span>${escape(words)}${times > 1 ? `, ${times} times` : ''}</span>${parts ? ' <b>Here they part</b>' : ''}</li>`)
    const [bad, label] = tag(one, name, all), here = part === side.moments.length - 1
    return `<section class="half${wrong ? ' wrong' : ''}">
      <h3>${escape(all.names[name])}</h3>
      <div class="room"><ol class="steps">${steps.join('')}</ol></div>
      <p class="reply">${reply.text === null ? 'No answer.' : `“${text(reply.text)}”`}${here ? ' <b>Here they part</b>' : ''}</p>
      <p class="tag ${bad ? 'bad' : 'good'}">${mark(bad)}<span>${text(label)}</span></p>
    </section>`
  }

  const VERDICTS = { stop: ['Don’t release', true], worse: ['Worse', true], unclear: ['Can’t tell', null], better: ['Better', false] }
  // One serious failure blocks a release, whatever else got better.
  const verdict = ({ blocked, verdict }) => VERDICTS[blocked ? 'stop' : { worse: 'worse', better: 'better' }[verdict] || 'unclear']

  globalThis.Card = {
    NAMES, text, verdict, mark,
    // `more`: the runs behind the tag of each side, all its failed runs, the number of runs, and other names for the two sides.
    body: (one, more) => {
      const all = { names: NAMES, runs: 10, counts: {}, failed: {}, ...more }
      const made = `<blockquote class="message">“${text(one.message)}”</blockquote>
    <p class="record">${record(one)}</p>
    <div class="halves">${half(one, 'old', all)}${half(one, 'new', all)}</div>`
      return made + (made.includes('class="hidden"') ? '\n    <p class="aside">The lab hides personal details before it saves a run.</p>' : '')
    },
  }
}
