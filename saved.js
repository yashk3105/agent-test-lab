// Answers the page from the saved files, where the lab's own server would answer.
{
  const kept = {}, failed = new Set()
  const stop = (kind, error) => { throw { kind, error } }
  const read = async (name, what) => {
    let answer
    try {
      // After a failure, the browser must not give its own copy of it again.
      answer = await fetch(`data/${name}.json`, failed.has(name) ? { cache: 'reload' } : {})
    } catch { stop('lost', 'This website could not be reached. Check your connection, and then try again.') }
    if (answer.status === 404) stop('absent', `This website lacks ${what}. Your connection is fine. Try again${name === 'versions' ? ' later' : ', or choose two other versions'}.`)
    if (!answer.ok) stop('refused', `This website could not send ${what}. It answered with the error ${answer.status}. Try again in a moment.`)
    try { return await answer.json() } catch { stop('broken', `This website sent ${what}, but it can't be read. Try again.`) }
  }
  const load = (name, what) => kept[name] ??= read(name, what).catch((error) => { delete kept[name]; failed.add(name); throw error })
  const find = async (path) => {
    const { pathname, searchParams } = new URL(path, 'http://saved'), names = await load('versions', 'the list of versions')
    if (pathname === '/api/versions') return names
    const pair = ['old', 'new'].map((side) => searchParams.get(side))
    if (searchParams.get('source') || pair[0] === pair[1] || pair.some((name) => !names.versions.includes(name))) stop('input', 'There is no saved answer for that. This is the first one.')
    const { comparison, cases } = await load(pair.join('-'), `the saved answer for ${pair.join(' and ')}`)
    if (pathname === '/api/comparison') return comparison
    const name = searchParams.get('case')
    return Object.hasOwn(cases, name) ? cases[name] : stop('input', 'This case is not among those to look at for these two versions.')
  }
  // Some cases point to another one by its id, which this page never shows.
  const pointed = (text) => text.replace(/\bthat c\d\d must\b/, 'that another customer must').replace(/^The order of c\d\d\b/, 'The order of another case')
  globalThis.saved = async (path) => {
    try {
      const data = structuredClone(await find(path))
      for (const one of data.cases || []) one.situation = pointed(one.situation)
      return { ok: true, json: async () => data }
    } catch (error) { return { ok: false, json: async () => error } }
  }

  // The lab's reasons in words for a visitor who doesn't know its names for things. The numbers stay.
  const what = { result: 'outcome', way: 'way there' }
  const reason = (text) => {
    const all = /^`(result|way)` is (worse|better) over all cases together: (\d+) failed runs, before (\d+)\..* the limit is ([\d.]+)\.$/.exec(text)
    if (all) return `The ${what[all[1]]} is ${all[2]} over all cases together: ${all[3]} failed runs, before ${all[4]}. Chance alone makes such a difference at most once in ${Math.round(1 / all[5])} times.`
    const single = /^`(result|way)` is (worse|better) in a case by itself: (.+)\.$/.exec(text)
    if (!single) return text
    const many = single[3].split(', ').length
    return `The ${what[single[1]]} is clearly ${single[2]} in ${many === 1 ? '1 case. It is' : `${many} cases. They are`} in the list on this page.`
  }
  globalThis.reasons = (texts) => {
    const told = texts.map(reason), first = texts.findIndex((text) => /^`(result|way)`/.test(text))
    if (first >= 0) told.splice(first, 0, 'The lab judges each run twice. The outcome: did it end right, with nothing forbidden done? The way there: did it take the right steps?')
    return told
  }

  // Says what a stand-in such as [city abcdefghij] is, below the first text that shows one.
  globalThis.explain = (box) => {
    const all = [...box.querySelectorAll('h1, h2, p, li, pre')].filter((one) => /\[[a-z_]+ [a-z]{10}\]/.test(one.textContent))
    const first = all.find((one) => !one.closest('details')) || all[0]
    if (!first) return
    const [shown] = /\[[a-z_]+ [a-z]{10}\]/.exec(first.textContent), note = document.createElement(first.matches('li') ? 'li' : 'p')
    note.className = 'hides'
    note.textContent = `${shown} stands for a personal detail. The lab hides names, cities and email addresses before it saves a run, even these invented ones.`
    first.after(note)
  }
}
