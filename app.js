// What the page does: the replay on the first screen, the list of cases, and the comparisons further down.
{
  const $ = (id) => document.getElementById(id)
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const element = (tag, name, html = '') => Object.assign(document.createElement(tag), { className: name, innerHTML: html })
  const FAILED = 'The saved results could not be loaded.'

  // Saved answers
  const kept = {}
  const load = (name) => kept[name] ??= fetch(`data/${name}.json`, { cache: 'no-cache' })
    .then((answer) => { if (!answer.ok) throw Error(answer.status); return answer.json() })
    .catch((error) => { delete kept[name]; throw error })

  // The card for one case of a comparison
  const shown = ({ comparison, cases, counts }, id, names) => {
    const item = comparison.cases.find((one) => one.id === id)
    return Card.body(cases[id], { counts: counts[id], failed: { old: item.old_failed, new: item.new_failed }, runs: comparison.runs, ...names && { names } })
  }

  // The first screen. Its first case is in the page itself, so the replay needs nothing from the network.
  const card = $('card'), body = $('body'), opening = body.innerHTML, first = $('place').textContent
  let timers = [], place = 0, turns = 0
  const say = (words) => { $('spoken').textContent = words }
  const finish = () => {
    card.dataset.stage = 'done'
    $('next').hidden = false
    $('watch').textContent = 'Watch it again'
    say(`${body.querySelector('.bad').textContent}. ${card.querySelector('.verdict').textContent}.`)
  }

  $('watch').onclick = () => {
    timers.forEach(clearTimeout)
    turns += 1; place = 0
    body.innerHTML = opening
    $('place').textContent = first
    say('')
    card.dataset.stage = still.matches ? 'done' : 'play'
    // On a small screen the card is below the words.
    const box = card.getBoundingClientRect()
    if (box.top < 0 || box.bottom > innerHeight) card.scrollIntoView({ block: 'start', behavior: still.matches ? 'auto' : 'smooth' })
    if (still.matches) { finish(); return }
    const [left, right] = [...body.querySelectorAll('.steps')].map((list) => [...list.children])
    const waiting = [[left[0], right[0]], [left[1], right[1]], body.querySelectorAll('.reply'), body.querySelectorAll('.tag'), [card.querySelector('.verdict')]]
    waiting.forEach((group) => group.forEach((one) => one.classList.add('wait')))
    timers = waiting.map((group, k) => setTimeout(() => group.forEach((one) => one.classList.remove('wait')), [500, 1500, 2700, 3300, 3800][k]))
    timers.push(setTimeout(finish, 4000))
  }

  $('next').onclick = async () => {
    const mine = turns += 1
    let saved
    try { saved = await load('v00-v05') } catch { if (mine === turns) { $('place').textContent = 'Could not load. Try again.'; say(FAILED) } return }
    if (mine !== turns) return
    const serious = saved.comparison.cases.filter((one) => one.serious)
    place = (place + 1) % serious.length
    body.innerHTML = shown(saved, serious[place].id)
    $('place').textContent = first.replace('case 1', `case ${place + 1}`)
    say(`${$('place').textContent}. ${body.querySelector('.message').textContent} ${body.querySelector('.bad').textContent}.`)
  }

  // All cases, in three groups. Each opens in its place.
  const pips = (wrong, of) => `<span class="pips" aria-hidden="true">${Array.from({ length: of }, (_, k) => `<i${k < wrong ? ' class="on"' : ''}></i>`).join('')}</span>`
  const score = (name, wrong, of) => `<span class="score"><span>${name}: ${wrong} of ${of} wrong</span>${pips(wrong, of)}</span>`
  let made = 0
  const row = (situation, wrong, runs, inner) => {
    const box = element('div', 'item'), id = `case-${made += 1}`
    const button = element('button', 'case', `<span class="what">${Card.text(situation)}</span>${score('Current', wrong.old, runs)}${score('New', wrong.new, runs)}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>`)
    const inside = element('div', 'inside')
    inside.id = id; inside.hidden = true
    button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', id)
    button.onclick = () => {
      if (!inside.firstChild) inside.append(element('div', 'card', inner()))
      inside.hidden = !inside.hidden
      button.setAttribute('aria-expanded', String(!inside.hidden))
    }
    box.append(button, inside)
    return box
  }
  const list = async () => {
    $('problem').hidden = true
    try {
      const [saved, alike] = await Promise.all([load('v00-v05'), load('alike')]), { cases, runs } = saved.comparison
      const rows = (serious) => cases.filter((one) => one.serious === serious)
        .map((one) => row(one.situation, { old: one.old_failed, new: one.new_failed }, runs, () => shown(saved, one.id)))
      $('serious').replaceChildren(...rows(true))
      $('skipped').replaceChildren(...rows(false))
      $('alike').replaceChildren(...Object.values(alike).map((one) => row(one.situation, { old: 0, new: 0 }, runs, () => Card.body(one, { runs }))))
    } catch { $('problem').hidden = false }
  }
  $('again').onclick = list

  // The verdict on two versions, and their cases one after the other
  const badge = (found) => { const [words, bad] = Card.verdict(found); return `<span class="badge${bad ? ' bad' : bad === false ? ' good' : ''}">${words}</span>` }
  const summary = ({ comparison: { cases, cases_total: total, runs } }) => {
    if (!cases.length) return `The lab ran all ${total} cases ${runs} times each and saw no difference.`
    const worse = cases.filter((one) => one.new_failed > one.old_failed).length, better = cases.filter((one) => one.new_failed < one.old_failed).length
    if (worse && !cases.some((one) => one.old_failed)) return `The new version goes wrong in ${worse} of ${total} cases.`
    const told = [worse && `goes wrong more often in ${worse}`, better && `goes wrong less often in ${better}`].filter(Boolean)
    return told.length ? `Of ${total} cases, the new version ${told.join(' and ')}.` : `The two go wrong equally often, in ${cases.length} of ${total} cases, but in other ways.`
  }
  const cards = (saved, names, ids) => {
    const { cases } = saved.comparison
    if (!cases.length) return []
    let at = 0
    const box = element('article', 'card', '<header class="head"><p></p><p></p></header><div></div><footer class="foot"><p></p><button class="plain" type="button">Next case</button></footer>')
    const [head, inside, foot] = box.children
    const show = () => {
      const one = cases[at]
      head.firstChild.textContent = ids ? `Customer, ${one.id}` : 'Customer'
      head.lastChild.textContent = `Case ${at + 1} of ${cases.length}`
      inside.innerHTML = shown(saved, one.id, names)
      // Without a record of the order, the card says this already.
      foot.firstChild.innerHTML = Card.text(one.situation)
      if (inside.querySelector('.record').textContent === foot.firstChild.textContent) foot.firstChild.textContent = ''
    }
    foot.lastChild.hidden = cases.length < 2
    foot.lastChild.onclick = () => { at = (at + 1) % cases.length; show() }
    show()
    return [box]
  }
  let asked = 0
  const result = async (box, name, make) => {
    const mine = box.dataset.asked = String(asked += 1)
    let inside
    try { inside = make(await load(name)) } catch {
      const again = element('button', 'plain', 'Try again')
      again.type = 'button'; again.onclick = () => result(box, name, make)
      inside = [element('p', 'told', FAILED), again]
    }
    if (box.dataset.asked !== mine) return
    box.replaceChildren(...inside)
    box.hidden = false
  }

  const diff = (changed) => changed.map((one) => `<h4>${one.part}</h4><dl class="diff"><div><dt>Current version</dt><dd>${Card.text(one.old)}</dd></div><div><dt>Changed to</dt><dd>${Card.text(one.new)}</dd></div></dl>`).join('')
  const open = (one, button) => {
    for (const other of document.querySelectorAll('.tile')) other.setAttribute('aria-pressed', String(other === button))
    $('hint').hidden = true
    result($('change'), `v00-${one.version}`, (saved) => [
      element('div', 'told', `<h3>Change ${one.number} ${badge(saved.comparison)}</h3><p>${one.harmless ? 'A harmless change.' : 'A planted fault.'} ${summary(saved)}</p>${diff(one.changed)}`),
      ...cards(saved, { old: Card.NAMES.old, new: `Change ${one.number}` })])
  }

  const setUp = async () => {
    let versions
    try { versions = await load('versions') } catch { $('hint').textContent = `${FAILED} Load the page again.`; $('picker').hidden = true; return }
    for (const one of versions.changes) {
      const [words, bad] = Card.verdict(one)
      const button = element('button', 'tile', `<span>Change <b>${one.number}</b></span><span class="word${bad ? ' bad' : ''}">${words}</span>`)
      button.setAttribute('aria-pressed', 'false')
      button.onclick = () => open(one, button)
      $(one.harmless ? 'harmless' : 'faulty').append(button)
    }
    for (const side of ['old', 'new']) $(side).append(...versions.versions.map((name) => new Option(name, name, false, name === versions.first[side])))
    $('picker').onsubmit = (event) => {
      event.preventDefault()
      const names = { old: $('old').value, new: $('new').value }
      if (names.old === names.new) {
        delete $('pair').dataset.asked
        $('pair').replaceChildren(element('p', 'told', 'Choose two different versions.')); $('pair').hidden = false
        return
      }
      result($('pair'), `${names.old}-${names.new}`, (saved) => [
        element('div', 'told', `<h3>${names.old} to ${names.new} ${badge(saved.comparison)}</h3><p>${summary(saved)}</p><ul class="why">${saved.comparison.why.map((one) => `<li>${Card.text(one).replace(/`(.*?)`/g, '<code>$1</code>')}</li>`).join('')}</ul>`),
        ...cards(saved, names, true)])
    }
  }
  list(); setUp()
}
