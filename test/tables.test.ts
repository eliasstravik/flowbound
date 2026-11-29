// A table read a page at a time, searched and sorted in the database: what the Data page shows of 10,000 rows.
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fakeProvider, project } from "./helpers.ts"

let provider: Awaited<ReturnType<typeof fakeProvider>>
let p: ReturnType<typeof project>
const table = async (input: Record<string, unknown>) => {
  const out = await p.page("table", input)
  if (!out.ok) throw new Error(out.error)
  return out.result as { total: number; found?: number; columns: { name: string }[]; rows: { cells: unknown[] }[] }
}
const first = (v: { rows: { cells: unknown[] }[] }, n = 3) => v.rows.slice(0, n).map((r) => r.cells[0])

before(async () => {
  provider = await fakeProvider()
  p = project(provider.host)
  fs.writeFileSync(path.join(p.root, "sizes.csv"), "company,employees,note\nKestrel North,9,\nBluebird,100,big\nkestrel South,20,\nIronclad,n/a,unknown\nRedwood,1500,big\n")
})
after(async () => {
  await p.stop()
  await provider.close()
})

test("a list is searched in any column, whatever the capitals, and says how many it found", async () => {
  await p.fb("import sizes.csv --as sizes")
  const all = await table({ name: "sizes" })
  assert.deepEqual([all.total, all.found, all.rows.length], [5, undefined, 5])
  const kestrel = await table({ name: "sizes", search: "KESTREL" })
  assert.deepEqual([kestrel.total, kestrel.found, first(kestrel)], [5, 2, ["Kestrel North", "kestrel South"]])
  assert.deepEqual(first(await table({ name: "sizes", search: "big" })), ["Bluebird", "Redwood"])
  assert.deepEqual([(await table({ name: "sizes", search: "100%" })).found, (await table({ name: "sizes", search: "nobody" })).found], [0, 0])
})

test("a column of numbers sorts as numbers, not as text, and what is not a number comes after", async () => {
  assert.deepEqual(first(await table({ name: "sizes", sort: "employees" }), 5), ["Kestrel North", "kestrel South", "Bluebird", "Redwood", "Ironclad"])
  assert.deepEqual(first(await table({ name: "sizes", sort: "employees", desc: true }), 2), ["Redwood", "Bluebird"])
  assert.deepEqual(first(await table({ name: "sizes", sort: "company", desc: true }), 2), ["kestrel South", "Redwood"])
  // A page of it: the second two of the same order.
  assert.deepEqual(first(await table({ name: "sizes", sort: "employees", limit: 2, offset: 2 })), ["Bluebird", "Redwood"])
  await assert.rejects(table({ name: "sizes", sort: "nope" }), /sizes has no column called nope\. It has: company, employees, note\./)
  await assert.rejects(table({ name: "sizes", sort: 'x"; drop table sizes; --' }), /has no column called/)
})

test("one filter at a time: equals, does not equal, greater and less than as numbers, is missing", async () => {
  const f = async (field: string, operator: string, value?: string) => first(await table({ name: "sizes", field, operator, value, sort: "company" }), 5)
  assert.deepEqual(await f("note", "eq", "BIG"), ["Bluebird", "Redwood"])
  assert.deepEqual(await f("note", "ne", "big"), ["Ironclad", "Kestrel North", "kestrel South"])
  assert.deepEqual(await f("employees", "gt", "20"), ["Bluebird", "Redwood"])
  assert.deepEqual(await f("employees", "lt", "20"), ["Kestrel North"])
  assert.deepEqual(await f("note", "missing"), ["Kestrel North", "kestrel South"])
  // A filter and a search together, and the count of what they found.
  const both = await table({ name: "sizes", search: "kestrel", field: "employees", operator: "gt", value: "10" })
  assert.deepEqual([both.found, first(both)], [1, ["kestrel South"]])
  // A filter with no value yet narrows nothing; a column that is not there is refused.
  assert.equal((await table({ name: "sizes", field: "note", operator: "eq" })).found, undefined)
  await assert.rejects(table({ name: "sizes", field: "nope", value: "x" }), /no column called nope to filter by/)
  await assert.rejects(table({ name: "sizes", field: "note", operator: "like", value: "x" }), /"like" is not a filter/)
})

test("export: CSV or JSON of what the page shows, its filter, order and columns", async () => {
  const out = async (input: Record<string, unknown>) => {
    const r = await p.page("export", { table: "sizes", ...input })
    if (!r.ok) throw new Error(r.error)
    return r.result as { rows: number; truncated?: string; save: { name: string; text: string } }
  }
  const csv = await out({ field: "note", value: "big", sort: "employees", desc: true, columns: "company" })
  assert.deepEqual([csv.save.name, csv.save.text.trim().split(/\r?\n/)], ["sizes.csv", ["company", "Redwood", "Bluebird"]])
  const json = await out({ json: true, search: "kestrel", columns: "company,employees" })
  assert.deepEqual(
    [json.save.name, JSON.parse(json.save.text)],
    [
      "sizes.json",
      [
        { company: "Kestrel North", employees: "9" },
        { company: "kestrel South", employees: "20" },
      ],
    ],
  )
  assert.equal(json.truncated, undefined)
  assert.equal((await out({})).rows, 5)
})

test("results beside their list are searched and sorted the same way, across both", async () => {
  await p.page("set-key", { name: "fakedata", value: "sk-test-123" })
  await p.fb("import targets.csv")
  await p.fb("run find-sales-heads --try 10 --wait")
  const found = await table({ name: "sales_heads", search: "co4@corp.example" })
  assert.deepEqual([found.total, found.found, found.rows[0]!.cells[0]], [10, 1, "Co4"])
  // The list's own column and a result column, each in order.
  assert.deepEqual(first(await table({ name: "sales_heads", sort: "company", desc: true }), 2), ["Co9", "Co8"])
  const byEmail = await table({ name: "sales_heads", sort: "email", desc: true })
  const email = byEmail.columns.findIndex((c) => c.name === "email")
  assert.equal(byEmail.rows[0]!.cells[email], "co9@corp.example")
  assert.match(await p.fb("table sales_heads --search co4@corp.example"), /\(1 of 1 rows found in 10, made by Find sales heads/)
})

test("the build for Vercel carries what the pages are drawn with: the style sheet, the script and the fonts", async () => {
  assert.match(await p.fb("deploy --build-only"), /Built 1 workflow for Vercel/)
  const found = (fs.readdirSync(path.join(p.root, ".vercel", "output"), { recursive: true }) as string[]).filter((f) => f.includes(path.join("pages", "built"))).map((f) => path.basename(f))
  for (const file of ["page.css", "page.js", "geist.woff2", "geist-ext.woff2", "geist-mono.woff2"]) assert.ok(found.includes(file), `${file} is missing from the build`)
})

test("the build for Vercel carries execute's sandbox engine beside each function that boots Flowbound", () => {
  // Without it, every execute call live answered "no such file ... emscripten-module.wasm".
  const fns = path.join(p.root, ".vercel", "output", "functions")
  for (const dir of ["__app.func", ".well-known/workflow/v1/flow.func/app"]) assert.ok(fs.existsSync(path.join(fns, dir, "emscripten-module.wasm")), `the sandbox engine is missing from ${dir}`)
})

test("every live function carries the same starting guide as the installed command", () => {
  const fns = path.join(p.root, ".vercel", "output", "functions")
  for (const dir of ["__app.func", ".well-known/workflow/v1/flow.func/app"]) {
    assert.equal(fs.readFileSync(path.join(fns, dir, "start.md"), "utf8"), fs.readFileSync(path.join(p.root, "node_modules", "flowbound", "docs", "start.md"), "utf8"))
  }
})
