const assert = require("node:assert/strict")
const test = require("node:test")
const { matchStandingResult } = require("./match-standing-result.ts")

test("both teams absent: 0-0 yields two NP and zero table points", () => {
  assert.deepEqual(matchStandingResult(0, 0, "no_presentacion:both"), {
    home: { won: 0, lost: 0, np: 1, points: 0 },
    away: { won: 0, lost: 0, np: 1, points: 0 },
  })
})

test("single absence still awards two points to the present team only", () => {
  assert.deepEqual(matchStandingResult(20, 0, "no_presentacion:away"), {
    home: { won: 1, lost: 0, np: 0, points: 2 },
    away: { won: 0, lost: 0, np: 1, points: 0 },
  })
})

test("0-20 and 20-0 without a no-show reason count as normal defeats", () => {
  assert.deepEqual(matchStandingResult(0, 20, ""), {
    home: { won: 0, lost: 1, np: 0, points: 1 },
    away: { won: 1, lost: 0, np: 0, points: 2 },
  })
  assert.deepEqual(matchStandingResult(20, 0, null), {
    home: { won: 1, lost: 0, np: 0, points: 2 },
    away: { won: 0, lost: 1, np: 0, points: 1 },
  })
  assert.equal(matchStandingResult(0, 20, "no_presentacion:home").home.np, 1)
  assert.equal(matchStandingResult(0, 0, null).home.np, 0)
})

test("played matches award two for a win and one for a loss; ties do not award a win", () => {
  assert.equal(matchStandingResult(45, 40).away.points, 1)
  assert.equal(matchStandingResult(45, 40).home.points, 2)
  assert.equal(matchStandingResult(0, 0).away.points, 0)
})
