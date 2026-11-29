// The Data table: one table as one long scroll, as Revbound's grid does it. A slim toolbar (the table, search, Filter,
// refresh, Columns, Export and ⋯), a # and a name column that stay put, a header that stays, single-line rows, the
// count at the bottom. Only the rows near the screen are drawn; rows are read in windows of 60 to 200 once the scroll
// rests, and the rows on screen are read again every 15 seconds. Tap any cell for a side panel with its whole value
// and where it came from. The address keeps the table, search, filter, sort and columns, so a link reopens the view.

const ROW = 37
const OVERSCAN = 10
const SETTLE_MS = 120
const AGAIN_MS = 15_000
export const OPERATORS = { eq: "Equals", ne: "Does not equal", gt: "Greater than", lt: "Less than", missing: "Is missing" }
const SIGN = { eq: "=", ne: "≠", gt: ">", lt: "<" }
/** short_name -> short name */
export const words = (name) => String(name).replaceAll("_", " ")
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/

/** Complete web addresses only (a bare domain gets https://); emails, prose and other schemes stay text. */
export function webUrl(value) {
  const s = typeof value === "string" ? value.trim() : ""
  const absolute = /^https?:\/\//i.test(s)
  if (!s || /[\s\x00-\x1f\x7f\\]/.test(s) || (!absolute && !/^[^/:?#@]+\.[^/:?#@]+(?:[/:?#]|$)/.test(s))) return
  try {
    const url = new URL(absolute ? s : `https://${s}`)
    const labels = url.hostname.split(".")
    if (url.username || url.password) return
    const host = labels.every((l) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(l)) && /^(?:[a-z]{2,}|xn--[a-z0-9-]+)$/i.test(labels.at(-1))
    return absolute || host ? url.href : undefined
  } catch {
    return
  }
}
/** A list or object kept as JSON text (Flowbound's own tables) is shown as the list or object it is. */
const parsed = (v) => {
  if (typeof v !== "string" || !/^\s*[[{]/.test(v)) return v
  try {
    return JSON.parse(v)
  } catch {
    return v
  }
}
export const plain = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v))
/** "28 Nov 2026, 19:45": a stored moment in the reader's own time. */
export const dated = (at) => {
  const d = new Date(at)
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`
}
const clock = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

/**
 * A small panel under a button, closed by a tap outside it or Escape: the browser's own popover, placed by hand so it
 * stays on the screen.
 */
export function popover(fb, button, panel, width) {
  const { h } = fb
  panel.setAttribute("popover", "auto")
  panel.classList.add("pop")
  const place = () => {
    const r = button.getBoundingClientRect()
    const w = Math.min(width, innerWidth - 16)
    panel.style.width = `${w}px`
    panel.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`
    const below = r.bottom + 4
    panel.style.top = `${Math.max(8, Math.min(below, innerHeight - panel.offsetHeight - 8))}px`
  }
  button.setAttribute("aria-haspopup", "dialog")
  button.setAttribute("aria-expanded", "false")
  panel.addEventListener("toggle", (e) => {
    button.setAttribute("aria-expanded", String(e.newState === "open"))
    if (e.newState === "open") place()
  })
  button.addEventListener("click", () => {
    if (panel.matches(":popover-open")) return panel.hidePopover()
    panel.dispatchEvent(new Event("opening"))
    panel.showPopover()
    place()
    panel.querySelector("input:not([type=checkbox]), select, button")?.focus()
  })
  void h
  return panel
}
/** A menu of actions under a button: Export, ⋯. */
export function menu(fb, button, items) {
  const { h } = fb
  const list = h("div", { role: "menu", class: "menu-list" }, items.filter(Boolean).map((it) => {
    if (it.nodeType) return it.addEventListener("click", () => setTimeout(() => list.hidePopover())), it
    const b = h("button", { type: "button", role: "menuitem", class: it.cls, disabled: it.disabled }, it.label)
    b.onclick = () => (list.hidePopover(), it.run(b))
    return b
  }))
  return popover(fb, button, list, 200)
}

/** A cell's value, in one line: a grey dash for nothing, a date in words, a web address as a link, a list counted. */
export function cellView(fb, value, answer) {
  const { h } = fb
  const v = parsed(value)
  if (v === null || v === undefined || v === "") return h("span", { class: "none" }, answer ? "not found" : "—")
  if (typeof v === "object") return h("span", { class: "more" }, Array.isArray(v) ? `${v.length} ${v.length === 1 ? "entry" : "entries"}` : "View details")
  if (typeof v === "string" && ISO.test(v)) return h("time", { datetime: v, title: v }, dated(v))
  const url = webUrl(v)
  if (url) return h("a", { class: "link", href: url, target: "_blank", rel: "noopener noreferrer", tabindex: "-1", onclick: (e) => e.stopPropagation() }, String(v))
  return String(v)
}
/** A list or object as nested lists: lists numbered, objects as named fields. For the side panel. */
export function structured(fb, value) {
  const { h } = fb
  const v = parsed(value)
  if (Array.isArray(v)) return h("ol", { class: "tidy" }, v.map((x, i) => h("li", {}, x && typeof x === "object" ? [h("div", { class: "sub" }, [x.title ?? x.name, x.company_name].filter(Boolean).join(" · ") || `Entry ${i + 1}`), structured(fb, x)] : cellView(fb, x))))
  if (v && typeof v === "object") return h("dl", { class: "tidy" }, Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [h("dt", {}, words(k)), h("dd", {}, x && typeof x === "object" ? structured(fb, x) : cellView(fb, x))]))
  return cellView(fb, v)
}

/**
 * The grid. o: { name, tables: [{ name, short, group }], label, open (the way one step deeper), none (empty text) }.
 * Resolves once the first rows are read, so a table that is not there is said by the page's own failure.
 */
export async function grid(fb, o) {
  const { h, call, ui } = fb
  const p = fb.params()
  const name = o.name
  const narrow = { search: p.q || undefined, field: p.field || undefined, operator: p.op || undefined, value: p.value ?? undefined }
  const sort = p.sort || undefined
  const desc = !!p.desc
  const ask = (offset, limit) => call("table", { name, limit, offset, ...narrow, sort, desc: desc || undefined })
  const first = await ask(0, 60)
  const all = first.columns
  const chosen = p.cols ? p.cols.split(",").filter((c) => all.some((x) => x.name === c)) : []
  const shown = (chosen.length ? all.filter((c) => chosen.includes(c.name)) : all).map((c) => ({ ...c, at: all.indexOf(c) }))
  const narrowed = !!(narrow.search || (narrow.field && (narrow.operator === "missing" || narrow.value)))
  const rows = new Map()
  const failedAt = new Set()
  let total = first.found ?? first.total
  let win = { offset: 0, limit: 60 }
  first.rows.forEach((r, i) => rows.set(i, r))
  let selected = null
  let updated = clock()

  // ---- the toolbar ----
  const reset = { q: null, field: null, op: null, value: null, sort: null, desc: null, cols: null }
  const pick = o.tables && o.tables.length > 1
    ? h("select", { class: "select table-pick", name: "table", "aria-label": "Table", onchange: (e) => fb.stay({ ...reset, table: e.target.value }) },
        Object.entries(Object.groupBy(o.tables, (t) => t.group || "Your tables")).map(([group, ts]) => h("optgroup", { label: group }, ts.map((t) => h("option", { value: t.name, selected: t.name === name }, t.short || t.name)))))
    : null
  let typing
  const q = h("input", { class: "input", type: "search", name: "q", placeholder: "Search data", "aria-label": "Search data", autocomplete: "off", value: p.q || "" })
  const find = () => (clearTimeout(typing), (q.value.trim() || "") !== (fb.params().q || "") && fb.stay({ q: q.value.trim() || null }))
  q.addEventListener("input", () => (clearTimeout(typing), (typing = setTimeout(find, 350))))
  q.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), find()))

  // Filter: a column, a kind of match and a value; one at a time, shown as a chip with its own remove.
  const filterBtn = h("button", { class: "btn", "data-variant": "outline", "data-size": "sm", type: "button" }, ui.icon("list-filter"), "Filter")
  const field = h("select", { class: "select", name: "filter-field", "aria-label": "Filter field" }, h("option", { value: "" }, "Choose a field"), all.map((c) => h("option", { value: c.name, selected: c.name === narrow.field }, words(c.name))))
  const op = h("select", { class: "select", name: "filter-operator", "aria-label": "Filter operator" }, Object.entries(OPERATORS).map(([k, v]) => h("option", { value: k, selected: k === (narrow.operator || "eq") }, v)))
  const value = h("input", { class: "input", name: "filter-value", "aria-label": "Filter value", placeholder: "Value", autocomplete: "off", value: narrow.value ?? "" })
  const sync = () => (value.hidden = op.value === "missing")
  op.onchange = sync
  sync()
  const apply = h("button", { class: "btn", "data-size": "sm", type: "submit" }, "Apply")
  const filterPanel = h("form", { class: "filter-pop", "aria-label": "Filter", onsubmit: (e) => {
    e.preventDefault()
    if (!field.value) return field.focus()
    filterPanel.hidePopover()
    fb.stay({ field: field.value, op: op.value === "eq" ? null : op.value, value: op.value === "missing" ? null : value.value })
  } }, field, op, value, apply)
  popover(fb, filterBtn, filterPanel, 280)
  const chip = narrow.field && (narrow.operator === "missing" || narrow.value)
    ? h("span", { class: "chip" }, `${words(narrow.field)} ${narrow.operator === "missing" ? "is missing" : `${SIGN[narrow.operator || "eq"]} ${narrow.value}`}`,
        h("button", { type: "button", "aria-label": "Remove filter", onclick: () => fb.stay({ field: null, op: null, value: null }) }, ui.icon("x")))
    : null

  const refresh = h("button", { class: "btn", "data-variant": "outline", "data-size": "icon-sm", type: "button", "aria-label": "Refresh", title: `Updated ${updated}` }, ui.icon("refresh-cw"))
  refresh.onclick = () => fb.act(refresh, async () => (await again(), say(`Updated ${updated}`)))

  // Columns: a draft of ticked columns (at least one) applied at once, or Reset to all.
  const colsBtn = h("button", { class: "btn", "data-variant": "outline", "data-size": "sm", type: "button" }, ui.icon("columns-3"), "Columns", h("span", { class: "count" }, String(shown.length)))
  const colsPanel = h("div", { class: "cols-pop", role: "dialog", "aria-label": "Display columns" })
  colsPanel.addEventListener("opening", () => {
    const draft = new Set(shown.map((c) => c.name))
    const count = h("p", { class: "sub" })
    const box = h("div", { class: "cols-list", role: "group", "aria-label": "Visible columns" })
    const search = h("input", { class: "input", type: "search", name: "column-search", placeholder: "Search columns", "aria-label": "Search columns", autocomplete: "off" })
    const list = () => {
      count.textContent = `${draft.size} of ${all.length} selected`
      const t = search.value.trim().toLowerCase()
      const hits = all.filter((c) => `${words(c.name)} ${c.name}`.toLowerCase().includes(t))
      box.replaceChildren(...(hits.length ? hits.map((c) => h("label", {}, h("input", { type: "checkbox", name: "visible-columns", value: c.name, checked: draft.has(c.name), disabled: draft.size === 1 && draft.has(c.name), onchange: (e) => (e.target.checked ? draft.add(c.name) : draft.delete(c.name), list()) }), h("span", {}, words(c.name)))) : [h("p", { class: "sub" }, "No matching columns.")]))
    }
    search.oninput = list
    list()
    colsPanel.replaceChildren(h("header", {}, h("b", {}, "Display columns"), count), search, box,
      h("footer", {}, h("button", { class: "btn", "data-variant": "ghost", "data-size": "sm", type: "button", onclick: () => (colsPanel.hidePopover(), fb.stay({ cols: null })) }, "Reset"),
        h("button", { class: "btn", "data-size": "sm", type: "button", onclick: () => (colsPanel.hidePopover(), fb.stay({ cols: draft.size === all.length ? null : all.filter((c) => draft.has(c.name)).map((c) => c.name).join(",") })) }, "Apply")))
  })
  popover(fb, colsBtn, colsPanel, 304)

  // Export: CSV or JSON of the current filter, order and columns; it stops at 10,000 rows or 5 MB and says so.
  const can = fb.supports("export") && !o.chat
  const download = async (format) => {
    const out = await call("export", { table: name, ...narrow, sort, desc: desc || undefined, columns: chosen.length ? shown.map((c) => c.name).join(",") : undefined, [format]: true })
    if (out.tooBigForChat) return say(out.tooBigForChat)
    const a = h("a", { href: URL.createObjectURL(new Blob([out.save.text], { type: out.save.type || "text/csv" })), download: out.save.name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    say(`Export complete at ${clock()}.${out.truncated ? ` ${out.truncated}` : ""}`)
  }
  const exports = () => [
    { label: "Export CSV", disabled: !total, run: (b) => fb.act(b, () => download("csv")) },
    { label: "Export JSON", disabled: !total, run: (b) => fb.act(b, () => download("json")) },
  ]
  const exportBtn = can ? h("button", { class: "btn roomy", "data-variant": "outline", "data-size": "sm", type: "button" }, "Export", ui.icon("chevron-down")) : null
  if (exportBtn) menu(fb, exportBtn, exports())
  const deeper = o.chat ? null : fb.deeper(o.open)
  if (deeper) {
    deeper.removeAttribute("class")
    deeper.removeAttribute("data-variant")
    deeper.setAttribute("role", "menuitem")
    deeper.replaceChildren("Open database", ui.icon("arrow-up-right"))
  }
  const moreBtn = can || deeper ? h("button", { class: `btn${deeper ? "" : " cramped"}`, "data-variant": "outline", "data-size": "icon-sm", type: "button", "aria-label": "More" }, ui.icon("ellipsis")) : null
  // The two exports in ⋯ only show when Export itself is folded away (a phone); Open database always.
  if (moreBtn) menu(fb, moreBtn, [...(can ? exports().map((x) => ({ ...x, cls: "cramped" })) : []), deeper])

  const toolbar = h("div", { class: "toolbar grid-bar", role: "search" }, pick, q, filterBtn, filterPanel, chip, h("div", { class: "grid-actions" }, refresh, colsBtn, colsPanel, exportBtn, moreBtn))

  // ---- the grid ----
  const label = (c) => words(c.name)
  const heading = (c, k) => {
    const on = sort === c.name
    return h("th", { scope: "col", class: k === 0 ? "pinned" : null, "aria-sort": on ? (desc ? "descending" : "ascending") : "none" },
      h("button", { type: "button", title: `Sort by ${label(c)}`, onclick: () => fb.stay({ sort: c.name, desc: on && !desc ? 1 : null }) }, label(c), on ? h("span", { "aria-hidden": "true" }, desc ? " ↓" : " ↑") : null))
  }
  const body = h("tbody")
  const width = (c, k) => (k === 0 ? 220 : 200)
  const table = h("table", { class: "data-grid", role: "grid", "aria-label": o.label || name, "aria-readonly": "true", style: `width:${56 + shown.reduce((n, c, k) => n + width(c, k), 0)}px` },
    h("colgroup", {}, h("col", { style: "width:56px" }), shown.map((c, k) => h("col", { style: `width:${width(c, k)}px` }))),
    h("thead", {}, h("tr", {}, h("th", { class: "num", "aria-label": "Row number" }, "#"), shown.map(heading))),
    body)
  const box = h("div", { class: "grid-scroll", tabindex: "-1" }, table)
  const panel = h("aside", { class: "cell-panel", "aria-label": "Cell value", hidden: true })
  const pane = h("div", { class: "grid-pane" }, box, panel)
  const count = h("span", { class: "num" })
  const said = h("p", { class: "grid-said", role: "status" })
  const trouble = h("p", { class: "grid-trouble", role: "alert", hidden: true })
  const foot = h("div", { class: "grid-foot" }, count, said)
  function say(text) {
    said.textContent = text
  }

  const cell = (r, i, c, k) => {
    const td = h("td", { role: "gridcell", class: k === 0 ? "pinned" : null, tabindex: selected && selected[0] === i && selected[1] === k ? "0" : "-1", "data-row": i, "data-col": k, "aria-selected": selected && selected[0] === i && selected[1] === k ? "true" : null },
      cellView(fb, r.cells[c.at], c.of === "result"))
    td.onclick = () => choose(i, k, true)
    return td
  }
  const span = shown.length + 1
  function draw() {
    const top = Math.max(0, box.scrollTop - ROW)
    const firstRow = Math.floor(top / ROW)
    const lastRow = Math.ceil((box.scrollTop + box.clientHeight) / ROW)
    const start = Math.max(0, firstRow - OVERSCAN)
    const end = Math.min(total, lastRow + 1 + OVERSCAN)
    const focused = box.contains(document.activeElement) && document.activeElement.matches("td")
    const out = []
    if (start) out.push(h("tr", { class: "spacer", "aria-hidden": "true" }, h("td", { colspan: span, style: `height:${start * ROW}px` })))
    for (let i = start; i < end; i++) {
      const r = rows.get(i)
      out.push(h("tr", { "data-index": i, "aria-rowindex": i + 2 }, h("th", { scope: "row", class: "num" }, String(i + 1)),
        r ? shown.map((c, k) => cell(r, i, c, k)) : h("td", { colspan: shown.length, class: "none" }, failedAt.has(i) ? "Rows unavailable. Refresh to try again." : "Loading…")))
    }
    if (total > end) out.push(h("tr", { class: "spacer", "aria-hidden": "true" }, h("td", { colspan: span, style: `height:${(total - end) * ROW}px` })))
    body.replaceChildren(...out)
    if (focused && selected) body.querySelector(`[data-row="${selected[0]}"][data-col="${selected[1]}"]`)?.focus({ preventScroll: true })
    count.textContent = `${total.toLocaleString("en-US")} ${narrowed ? "matching " : ""}${total === 1 ? "record" : "records"}`
    return { start, end }
  }
  // Waiting for the scroll to rest means dragging across a big table reads nothing on the way.
  let settle
  let frame
  const read = async (offset, limit) => {
    try {
      const page = await ask(offset, limit)
      const n = page.found ?? page.total
      if (n !== total) rows.clear()
      total = n
      page.rows.forEach((r, i) => (rows.set(offset + i, r), failedAt.delete(offset + i)))
      win = { offset, limit }
      updated = clock()
      refresh.title = `Updated ${updated}`
      trouble.hidden = true
    } catch (e) {
      for (let i = offset; i < offset + limit; i++) if (!rows.has(i)) failedAt.add(i)
      // What loaded stays, with when; the reason is one red line with Retry.
      trouble.replaceChildren(`${String(e.message || e)} Showing what loaded at ${updated}. `, h("button", { type: "button", class: "link", onclick: () => again() }, "Retry"))
      trouble.hidden = false
    }
    draw()
  }
  const onScroll = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const { start, end } = draw()
      clearTimeout(settle)
      settle = setTimeout(() => {
        if (start >= win.offset && end <= win.offset + win.limit) return
        const limit = Math.min(200, Math.max(60, 2 * (end - start)))
        read(Math.max(0, start - ((limit - end + start) >> 1)), limit)
      }, SETTLE_MS)
    })
  }
  box.addEventListener("scroll", onScroll, { passive: true })
  new ResizeObserver(() => box.isConnected && draw()).observe(box)
  /** Read the rows on screen again: on ↻, and every 15 seconds while the page is looked at. */
  const again = () => read(win.offset, win.limit)
  const tick = setInterval(() => {
    if (!box.isConnected) return clearInterval(tick)
    if (!document.hidden) again()
  }, AGAIN_MS)

  // ---- a cell: selected with a tap or the arrow keys; its panel says what it is and where it came from ----
  let panelFor = null
  function choose(i, k, open) {
    selected = [i, k]
    for (const td of body.querySelectorAll("td[aria-selected]")) td.removeAttribute("aria-selected"), td.setAttribute("tabindex", "-1")
    const td = body.querySelector(`[data-row="${i}"][data-col="${k}"]`)
    if (td) td.setAttribute("aria-selected", "true"), td.setAttribute("tabindex", "0"), td.focus({ preventScroll: true })
    if (open || !panel.hidden) side(i, k)
  }
  async function side(i, k) {
    const r = rows.get(i)
    const c = shown[k]
    if (!r || !c) return
    const key = `${i}:${k}`
    if (panelFor === key && !panel.hidden) return
    panelFor = key
    const v = r.cells[c.at]
    const copyBtn = h("button", { class: "btn", "data-variant": "outline", "data-size": "sm", type: "button", onclick: () => fb.copy(plain(v)) }, ui.icon("copy"), "Copy value")
    const close = h("button", { class: "btn", "data-variant": "ghost", "data-size": "sm", type: "button", onclick: () => shut() }, "Close")
    const about = h("div", { class: "about" })
    const big = typeof parsed(v) === "object" && v !== null
    panel.replaceChildren(...[
      h("header", {}, h("h2", { class: "wrap-anywhere" }, big ? words(c.name) : v === null || v === undefined || v === "" ? (c.of === "result" ? "not found" : "—") : plain(v)), h("p", { class: "sub" }, `${words(c.name)}, row ${(i + 1).toLocaleString("en-US")}`)),
      big ? h("div", { class: "value" }, structured(fb, v)) : null,
      about,
      h("footer", {}, copyBtn, close)].filter(Boolean))
    panel.hidden = false
    pane.classList.add("open")
    const fact = r.facts?.[c.at]
    if (c.of === "list") return about.replaceChildren(h("p", { class: "sub" }, "From the list you gave (no call made)."))
    if (c.of !== "result" || r.id == null || !fb.supports("fact")) return
    about.replaceChildren(h("div", { class: "loading", role: "status", "aria-label": "Loading" }, h("span", { class: "skeleton w-full" }), h("span", { class: "skeleton w-2/3" })))
    try {
      if (fact) {
        const f = await call("fact", { id: fact })
        if (panelFor !== key) return
        about.replaceChildren(...[
          ui.facts(f.write
            ? [["To", f.from], ["When", `${f.boughtOn} (${f.age})`], ["Kind", "A write to another tool: done every time"], ["By", f.by]]
            : [["From", f.from], ["Bought", `${f.boughtOn} (${f.age})`], ["Cost", f.cost], ["Asking again", f.fresh ? "Free: Flowbound still holds this answer" : "Bought again next time"], ["By", f.by]]),
          f.endpoint || f.question ? h("p", { class: "sub wrap-anywhere" }, "Asked: ", h("span", { class: "font-mono" }, [f.endpoint, f.question].filter(Boolean).join(" "))) : null,
          ...(f.answer != null ? [h("p", { class: "sub" }, "Full answer"), h("pre", {}, JSON.stringify(f.answer, null, 1))] : [])].filter(Boolean))
      } else {
        const f = await call("fact", { into: name, row: r.id })
        if (panelFor !== key) return
        about.replaceChildren(...[
          h("p", { class: "sub" }, `Worked out by ${f.workedOutBy || "the workflow"}, from these calls:`),
          f.calls.length ? ui.facts(f.calls.map((x) => [`${x.from}${x.request?.path ? ` ${x.request.path}` : ""}`, x.cost])) : h("p", { class: "sub" }, "No calls were made for this row.")])
      }
    } catch (e) {
      about.replaceChildren(ui.note(String(e.message || e), "bad"))
    }
  }
  function shut() {
    panel.hidden = true
    panelFor = null
    pane.classList.remove("open")
    if (selected) body.querySelector(`[data-row="${selected[0]}"][data-col="${selected[1]}"]`)?.focus({ preventScroll: true })
  }
  panel.addEventListener("keydown", (e) => e.key === "Escape" && (e.preventDefault(), shut()))
  table.addEventListener("keydown", (e) => {
    if (!selected) return
    const [i, k] = selected
    if (e.key === "Escape" && !panel.hidden) return e.preventDefault(), shut()
    if (e.key === "Enter") return e.preventDefault(), side(i, k)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && !getSelection()?.toString()) {
      e.preventDefault()
      const r = rows.get(i)
      return r && fb.copy(plain(r.cells[shown[k].at]))
    }
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]
    if (!d) return
    e.preventDefault()
    const to = [Math.max(0, Math.min(total - 1, i + d[0])), Math.max(0, Math.min(shown.length - 1, k + d[1]))]
    // Past the drawn rows, bring the row on screen first.
    const y = to[0] * ROW
    if (y < box.scrollTop) box.scrollTop = y
    else if (y + 2 * ROW > box.scrollTop + box.clientHeight) box.scrollTop = y + 2 * ROW - box.clientHeight
    draw()
    choose(to[0], to[1], false)
  })

  const empty = !total
    ? narrowed
      ? ui.empty({ title: "No matching records.", actions: [h("button", { class: "btn", "data-variant": "outline", type: "button", onclick: () => fb.stay({ q: null, field: null, op: null, value: null }) }, "Show every row")] })
      : h("p", { class: "text-muted-foreground" }, o.none || "This table is empty.")
    : null
  if (empty) return [toolbar, empty]
  requestAnimationFrame(() => draw())
  draw()
  return [toolbar, trouble, pane, foot]
}

/**
 * Runs as a table: Workflow (with its run number), Status, Started, Duration, Cost; search, filters for workflow,
 * status and time, refresh, Newest and Older. Running runs come first. o.workflow: only that workflow's runs (its
 * Runs tab), so no workflow filter. Refreshed every 3 seconds while something runs, every 15 seconds otherwise.
 */
export async function runsTable(fb, o = {}) {
  const { h, call, ui } = fb
  const p = fb.params()
  const page = Math.max(1, Math.floor(Number(p.page)) || 1)
  const [got, flows] = await Promise.all([
    call("runs", { workflow: o.workflow || p.wf || undefined, status: p.status || undefined, since: p.period || undefined, search: p.q || undefined, offset: (page - 1) * 50, limit: 51 }),
    o.workflow ? null : call("workflows").catch(() => []),
  ])
  const runs = got.slice(0, 50)
  const narrowed = !!(p.wf || p.status || p.period || p.q)
  let typing
  const q = h("input", { class: "input", type: "search", name: "q", placeholder: "Search runs", "aria-label": "Search runs", autocomplete: "off", value: p.q || "" })
  q.addEventListener("input", () => (clearTimeout(typing), (typing = setTimeout(() => fb.stay({ q: q.value.trim() || null, page: null }), 350))))
  const pick = (name, label, options) =>
    h("select", { class: "select", name, "aria-label": label, onchange: (e) => fb.stay({ [name]: e.target.value || null, page: null }) }, options.map(([v, t]) => h("option", { value: v, selected: (p[name] || "") === v }, t)))
  const refresh = h("button", { class: "btn", "data-variant": "outline", "data-size": "icon-sm", type: "button", "aria-label": "Refresh", title: `Updated ${clock()}` }, ui.icon("refresh-cw"))
  refresh.onclick = () => fb.act(refresh, () => fb.redraw())
  const bar = h("div", { class: "toolbar runs-bar", role: "search" },
    q,
    flows ? pick("wf", "Workflow", [["", "All workflows"], ...flows.map((w) => [w.id, w.title])]) : null,
    pick("status", "Status", [["", "All statuses"], ["running", "Running"], ["waiting", "Waiting for a yes"], ["done", "Done"], ["failed", "Failed"], ["stopped", "Stopped"]]),
    pick("period", "Time", [["", "Any time"], ["day", "Past day"], ["week", "Past week"], ["month", "Past month"]]),
    refresh)
  const row = (r) =>
    h("tr", { class: "tap", onclick: (e) => e.target.closest("a") || fb.go("/runs", { run: r.run }) },
      h("td", {}, ui.link("/runs", { run: r.run }, r.title, { class: "font-medium no-underline hover:underline" }), h("span", { class: "rid" }, `#${r.run}${r.folder ? ` · ${r.folder.split("/").map((x) => x.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase())).join(" / ")}` : ""}`)),
      h("td", { "data-live": `state${r.run}` }, ui.runState(r)),
      h("td", { title: new Date(r.at).toLocaleString() }, fb.ago(r.at)),
      h("td", { class: "num text-right", "data-live": `took${r.run}` }, r.took || "—"),
      h("td", { class: "num text-right", "data-live": `cost${r.run}` }, r.spent.usd ? fb.money(r.spent.usd) : r.spent.writes ? `${r.spent.writes} writes` : "$0"))
  const turn = (label, to, off) => h("button", { class: "btn", "data-variant": "outline", "data-size": "sm", type: "button", disabled: off, onclick: () => fb.stay({ page: to > 1 ? to : null }) }, label)
  const table = runs.length
    ? h("div", { class: "table-container", tabindex: "0", role: "region", "aria-label": "Runs" },
        h("table", { class: "table runs" },
          h("thead", {}, h("tr", {}, ["Workflow", "Status", "Started", "Duration", "Cost"].map((t, i) => h("th", { scope: "col", class: i > 2 ? "text-right" : null }, t)))),
          h("tbody", {}, runs.map(row))))
    : narrowed
      ? h("div", { class: "gone" }, h("p", {}, "No runs match."), h("button", { class: "btn", "data-variant": "outline", type: "button", onclick: () => fb.stay({ q: null, wf: null, status: null, period: null, page: null }) }, "Show every run"))
      : h("p", { class: "text-muted-foreground" }, o.none || "No runs yet.")
  const foot = runs.length || page > 1 ? h("div", { class: "grid-foot justify-between" }, h("span", {}, "Running first · tap a run to open its page"), h("div", { class: "actions" }, turn("Newest", 1, page <= 1), turn("Older runs", page + 1, got.length <= 50))) : null
  fb.poll(runs.some((r) => r.state === "running") ? 3000 : 15_000)
  return [bar, table, foot].filter(Boolean)
}

/**
 * The table in a chat: three columns and five rows, Load more, and the count. The chat's ⤢ opens the whole Data table
 * in full screen.
 */
export async function chatTable(fb, name) {
  const { h, call } = fb
  let n = 5
  const t = await call("table", { name, limit: 5, offset: 0 })
  const cols = t.columns.slice(0, 3)
  const body = h("tbody")
  const rows = [...t.rows]
  const foot = h("span", { class: "num" })
  const more = h("button", { class: "btn", "data-variant": "outline", "data-size": "sm", type: "button" }, "Load more")
  const fill = () => {
    body.replaceChildren(...rows.slice(0, n).map((r) => h("tr", {}, cols.map((c) => h("td", {}, cellView(fb, r.cells[t.columns.indexOf(c)], c.of === "result"))))))
    const left = t.columns.length - cols.length
    foot.textContent = `${Math.min(n, t.total).toLocaleString("en-US")} of ${t.total.toLocaleString("en-US")}${left ? ` · ${left} more ${left === 1 ? "column" : "columns"} in full screen` : ""}`
    more.hidden = n >= t.total
  }
  more.onclick = () =>
    fb.act(more, async () => {
      const page = await call("table", { name, limit: 5, offset: rows.length })
      rows.push(...page.rows)
      n += 5
      fill()
    })
  fill()
  return [
    h("div", { class: "chat-table" }, h("table", { class: "table" }, h("thead", {}, h("tr", {}, cols.map((c) => h("th", { scope: "col" }, words(c.name))))), body)),
    h("div", { class: "grid-foot" }, foot, more),
  ]
}
