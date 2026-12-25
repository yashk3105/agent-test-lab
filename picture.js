// The bundle: one strand is one case. Where the versions part, the wrong way leaves as a band.
const Picture = (() => {
  const svg = document.querySelector('#picture')
  const make = (name, attributes, into) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name)
    for (const key in attributes) element.setAttribute(key, attributes[key])
    into.append(element)
    return element
  }
  const curve = (p, t) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k])
  // AIR: the least room between the bundle and any words.
  const AIR = 12, between = (phone) => phone ? 8 : 10, wordsFrom = (W) => W * (W <= 700 ? .45 : .57)
  const tall = (rows, phone) => rows.reduce((sum, row) => sum + row.high + between(phone), 0)
  let place = null, strands = [], thick = 1

  // The bundle in its usual place, or with its upper edge lower by `down` where words need the room.
  // It moves as a whole by up to `room`. After that it gets thinner from above, to half, and only then moves on.
  function bundle(total, down, room) {
    const W = svg.clientWidth, H = svg.clientHeight, phone = W <= 700, full = phone ? W * .3 : H * .36
    const thin = Math.min(Math.max(0, down - room), full / 2), shift = down - thin / 2, left = phone ? thin / 2 : 0
    const middle = (phone ? [[W + 14, H * .4], [W * .42, H * .385], [W * .135 - left, H * .47], [W * .135 - left, H * 1.02]]
      : [[-20, H * .765], [W * .37, H * .8], [W * .42, H * .34], [W + 20, H * .29]]).map(([x, y]) => [x, y + shift])
    const gap = (full - thin) / Math.max(total, 24)
    const at = (i, t) => {
      const a = curve(middle, t), b = curve(middle, t + .003), d = Math.hypot(b[0] - a[0], b[1] - a[1])
      const o = (i - (total - 1) / 2) * gap
      return [a[0] - (b[1] - a[1]) / d * o, a[1] + (b[0] - a[0]) / d * o]
    }
    return { W, H, phone, gap, at, total, shift }
  }

  // Whether the bundle keeps clear of all these boxes.
  function clear({ at, total }, words) {
    for (let across = 0; across <= 8; across++) for (let s = 0; s <= 96; s++) {
      const [x, y] = at((total - 1) * across / 8, s / 96 * .997)
      if (words.some((one) => x > one.left - AIR && x < one.right + AIR && y > one.top - AIR && y < one.bottom + AIR)) return false
    }
    return true
  }

  // Finds the least that the bundle must give way to the words.
  function layout(total, words, rows, foot) {
    const W = svg.clientWidth, H = svg.clientHeight, phone = W <= 700
    // Without bands the bundle can move freely. With bands it can move on a phone until it meets the first one.
    const room = !rows.length ? Infinity : phone ? Math.max(0, H - foot - tall(rows, phone) - H * .4 - W * .15) : 0
    const usual = bundle(total, 0, room)
    if (clear(usual, words)) return usual
    let low = 0, high = H
    while (high - low > 1) {
      const down = (low + high) / 2
      if (clear(bundle(total, down, room), words)) high = down
      else low = down
    }
    return bundle(total, high, room)
  }

  // The least height of the picture in which the words, half a bundle on a phone, and the bands stand below each other.
  function needs({ rows, foot, words }) {
    const W = svg.clientWidth, phone = W <= 700, lowest = (some) => Math.max(0, ...some.map((one) => one.bottom)) + AIR
    const above = lowest(words.filter((one) => phone || one.right > wordsFrom(W)))
    return Math.ceil(Math.max(lowest(words), above + (phone ? W * .15 + between(phone) : 0) + tall(rows, phone) + foot))
  }

  function path(i) {
    let d = ''
    for (let s = 0; s <= 48; s++) d += (s ? 'L' : 'M') + place.at(i, s / 48 * .997).map((v) => v.toFixed(1))
    return d
  }

  // A band starts as thin as its strand, at the step where the versions part, and widens.
  function band(i, step, y, high, from, broken) {
    let t = Math.min(.1 + step * .032, .42)
    // A phone has no width for the steps: the bundle runs down, and each band leaves just above its place.
    // It has its full height just before the words, and starts left of them, or the ground shows behind the letters.
    const full = place.phone ? from - 8 : from
    if (place.phone) for (t = .2; t < .95 && (place.at(i, t)[1] < y - 92 || place.at(i, t)[0] > from - 30); t += .005);
    const start = place.at(i, t), next = place.at(i, t + .01)
    const slope = (next[1] - start[1]) / (next[0] - start[0]), reach = (from - start[0]) * .42
    const line = [start, [start[0] + reach, start[1] + slope * reach * .55], [from - reach, y], [from, y]]
    const up = [], down = [], end = broken ? place.W * (place.phone ? .89 : .93) : place.W + 30
    for (let s = 0; s <= 40; s++) {
      if (place.phone) {
        // Both edges share every x and bend only once, so no pocket opens beside the band or behind its words.
        const t = s / 40, x = start[0] + (full - start[0]) * t * t, u = t * (2 - t)
        up.push([x, start[1] + (y - high / 2 - start[1]) * u]); down.unshift([x, start[1] + (y + high / 2 - start[1]) * u])
        continue
      }
      const p = curve(line, s / 40), q = curve(line, s / 40 + .004), d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      const ease = (s / 40) ** 2.3, half = place.gap * .4 * (1 - ease) + high / 2 * ease
      const nx = -(q[1] - p[1]) / d * half, ny = (q[0] - p[0]) / d * half
      up.push([p[0] - nx, p[1] - ny]); down.unshift([p[0] + nx, p[1] + ny])
    }
    return 'M' + [...up, [end, y - high / 2], [end, y + high / 2], ...down].map((p) => p.map((v) => v.toFixed(1))).join('L') + 'Z'
  }

  // The first `done` strands are cases that have run. The others stay faint.
  function grow(done) {
    strands.forEach((strand, i) => {
      strand.classList.toggle('ghost', i >= done)
      strand.setAttribute('stroke-width', i >= done ? .8 : thick)
    })
  }

  // rows: [{ kind, step, high, isNew }], from the top. `foot` is the room to leave below them.
  // words: [{ left, top, right, bottom }], the lines and buttons that the bundle must not touch.
  // Returns where the page puts the words of the rows.
  function draw({ total, rows = [], runs = 10, done = total, fade = false, cut = false, fresh = false, foot = 58, words = [] }) {
    svg.replaceChildren()
    place = layout(total, words, rows, foot)
    const { W, H, phone, gap, shift } = place
    svg.setAttribute('class', fresh ? 'fresh' : '')
    const defs = make('defs', {}, svg)
    const dots = make('pattern', { id: 'dots', width: 9, height: 9, patternUnits: 'userSpaceOnUse' }, defs)
    make('circle', { cx: 4.5, cy: 4.5, r: 2.1, class: 'dot' }, dots)
    if (fade || cut) {
      const shade = make('linearGradient', { id: 'shade', x1: 0, y1: 0, x2: phone ? 0 : 1, y2: phone ? 1 : 0 }, defs)
      const lower = phone ? shift / H : 0 // on a phone the cut moves with the bundle
      for (const [offset, light] of cut ? [[0, 1], [.46 + lower, 1], [.46 + lower, 0], [.6 + lower, 0], [.6 + lower, .3], [1, .3]] : [[0, 1], [.5, 1], [.97, 0]]) make('stop', { offset: Math.min(1, offset), 'stop-color': '#fff', 'stop-opacity': light }, shade)
      make('rect', { width: W, height: H, fill: 'url(#shade)' }, make('mask', { id: 'end', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H }, defs))
    }
    const group = make('g', { class: 'bundle', ...(fade || cut ? { mask: 'url(#end)' } : {}) }, svg)
    thick = Math.max(Math.min(.7, gap * .6), gap * (phone ? .84 : .76) * Math.min(runs, 10) / 10)
    strands = Array.from({ length: total }, (_, i) => make('path', { class: 'strand', d: path(i) }, group))
    grow(done)
    const room = between(phone), from = wordsFrom(W)
    let y = H - foot - tall(rows, phone) + room
    return rows.map((row, k) => {
      const strand = Math.max(0, phone ? k : total - rows.length + k)
      // Without this the bundle would show through the words of a band that fades.
      if (row.kind !== 'unknown') make('rect', { class: `ground${row.isNew ? ' new' : ''}`, x: from, y, width: W - from, height: row.high }, svg)
      const shape = make('path', { class: `band ${row.kind}${row.isNew ? ' new' : ''}`, d: band(strand, row.step, y + row.high / 2, row.high, from, row.kind === 'unknown') }, svg)
      shape.style.setProperty('--i', k)
      const spot = { top: y, height: row.high, left: from + (phone ? -6 : 6), shape, strand }
      y += row.high + room
      return spot
    })
  }

  // Marks the strand at this point and returns its number, or null.
  function strandAt(x, y) {
    let best = null
    if (place) for (let t = .01; t < 1 && best === null; t += .01) for (const i of [0, place.total - 1]) {
      const p = place.at(i, t)
      if (Math.abs(p[0] - x) > place.W * .008) continue
      const other = place.at(place.total - 1 - i, t), across = (y - p[1]) / (other[1] - p[1])
      if (across >= 0 && across <= 1) { best = Math.round((i ? 1 - across : across) * (place.total - 1)); break }
    }
    strands.forEach((strand, k) => strand.classList.toggle('on', k === best))
    return best
  }
  return { svg, draw, needs, grow, strandAt }
})()
