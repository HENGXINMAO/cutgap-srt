"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { solve, rate, parse } = require("./cutgap.js");
const sample = fs.readFileSync(path.join(__dirname, "platform.srt"), "utf8");
const rules = require("./rules.json");

// 10 fps, just for short exhaustive fixtures.
function make(pairs) {
  const stamp = (n) => "00:00:0" + Math.floor(n / 10) + "," + (n % 10) + "00";
  return pairs
    .map(([a, b], i) =>
      [i + 1, stamp(a) + " --> " + stamp(b), "Line " + (i + 1)].join("\n"),
    )
    .join("\n\n");
}
const run = (pairs, options = {}) =>
  solve(make(pairs), { fps: 10, duration: 1, gap: 0, ...options });
const frames = (report) => report.rows.map((r) => [r.start, r.end]);

test("platform example fits both cuts and becomes a fixed point", () => {
  const out = solve(sample, rules);
  assert.equal(out.radius, 5);
  assert.equal(out.witness, "cue 3 end");
  assert.deepEqual(frames(out), [
    [4, 24],
    [27, 47],
    [50, 70],
    [73, 100],
    [103, 126],
  ]);
  assert.equal(solve(out.srt, rules).srt, out.srt);
});
test("balance a collision across both cues", () => {
  const result = run(
    [
      [5, 10],
      [8, 12],
    ],
    { gap: 2 },
  );
  assert.deepEqual(frames(result), [
    [5, 8],
    [10, 12],
  ]);
  assert.equal(result.radius, 2);
});
test("the secondary objective leaves unrelated edges alone", () => {
  assert.deepEqual(
    frames(
      run(
        [
          [0, 0],
          [7, 13],
        ],
        { duration: 4 },
      ),
    ),
    [
      [0, 4],
      [7, 13],
    ],
  );
});
test("round half-frame solution toward the earlier time", () => {
  assert.deepEqual(frames(run([[3, 4]], { duration: 2 })), [[2, 4]]);
});
test("pinning one cue forces the other to absorb the delay", () => {
  assert.deepEqual(
    frames(
      run(
        [
          [0, 4],
          [4, 8],
        ],
        { locks: [1], gap: 3 },
      ),
    ),
    [
      [0, 4],
      [7, 8],
    ],
  );
  assert.throws(
    () =>
      run(
        [
          [0, 4],
          [4, 8],
        ],
        { locks: [1, 2], gap: 3 },
      ),
    /cue 2 start.*3 more frame/,
  );
});
test("midpoint on a cut chooses the next shot, ending on it is legal", () => {
  const out = run(
    [
      [1, 3],
      [1, 5],
    ],
    { cuts: [3, 3] },
  );
  assert.deepEqual(frames(out), [
    [1, 3],
    [3, 5],
  ]);
  assert.throws(
    () => run([[1, 5]], { cuts: [3], locks: [1] }),
    /outside its shot/,
  );
});
test("impossible shot capacity identifies the first failing edge", () => {
  assert.throws(
    () =>
      run(
        [
          [0, 1],
          [2, 4],
        ],
        { duration: 2, gap: 1, cuts: [4] },
      ),
    /cue 2 end.*1 more frame/,
  );
});
test("duplicate numeric IDs, BOM, CRLF, markup and non-Latin text survive", () => {
  const s =
    "\ufeff" +
    make([
      [1, 3],
      [5, 6],
    ])
      .replace("Line 1", "<i>列车</i>\n🚉  ")
      .replace("\n2\n", "\n1\n")
      .replaceAll("\n", "\r\n");
  const out = parse(solve(s, { fps: 10, duration: 1, locks: [2] }).srt);
  assert.deepEqual(
    out.map((r) => r.id),
    ["1", "1"],
  );
  assert.equal(out[0].text, "<i>列车</i>\n🚉  ");
  assert.equal(out[1].start, 500);
});
test("rational frame rates round trip at long and short offsets", () => {
  for (const fps of [
    "24000/1001",
    "30000/1001",
    "60000/1001",
    25,
    240,
    "701/31",
  ]) {
    const clock = rate(fps);
    for (let f = 0; f <= clock.last; f += 997) {
      assert.equal(clock.toFrame(clock.toMs(f)), f);
    }
    assert.ok(clock.toMs(clock.last) <= 359999999);
    assert.ok(clock.toMs(clock.last + 1) > 359999999);
  }
  assert.equal(rate("24000/1001").toFrame(1001000), 24000);
  assert.equal(rate(25).toFrame(20), 1);
});
test("invalid format and impossible rules fail explicitly", () => {
  for (const src of [
    "",
    make([[3, 1]]),
    make([
      [0, 1],
      [2, 3],
    ]).replace("\n\n", "\n"),
    sample.replace(",320", ",32"),
    sample.replace("00:00:00", "00:65:00"),
  ])
    assert.throws(() => solve(src));
  for (const opt of [
    { gap: -1 },
    { duration: 0 },
    { gap: 1.2 },
    { cuts: [0] },
    { locks: [2] },
    { fps: "24.0" },
    { fps: "1/0" },
    { fps: [25] },
    { fps: 500 },
  ])
    assert.throws(() => run([[1, 5]], opt));
});
test("CLI refuses overwrite and rejects unknown rules and invalid bytes", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cutgap-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const invoke = (...args) =>
    spawnSync(process.execPath, [path.join(__dirname, "cli.js"), ...args], {
      cwd: dir,
      encoding: "utf8",
    });
  fs.writeFileSync(path.join(dir, "in.srt"), sample);
  const out = invoke("in.srt", "out.srt");
  assert.equal(out.status, 0);
  assert.ok(!out.stdout.includes("train"));
  assert.equal(
    fs.readFileSync(path.join(dir, "out.srt"), "utf8"),
    solve(sample).srt,
  );
  assert.equal(invoke("in.srt", "in.srt").status, 1);
  assert.equal(fs.readFileSync(path.join(dir, "in.srt"), "utf8"), sample);
  fs.writeFileSync(path.join(dir, "rules.json"), '{"lock":[5]}');
  assert.equal(invoke("in.srt", "bad.srt", "rules.json").status, 1);
  fs.writeFileSync(path.join(dir, "bad-input.srt"), Buffer.from([255]));
  assert.equal(invoke("bad-input.srt", "bad.srt").status, 1);
  assert.ok(!fs.existsSync(path.join(dir, "bad.srt")));
});

// Enumerate every legal pair, independently of offsets and isotonic regression.
// Fixtures end before frame 10. A hard cut there keeps the oracle finite.
function oracle(pairs, { duration, gap, cuts, locks }) {
  let best;
  function visit(i, earliest, cost, sum) {
    if (i === pairs.length) {
      if (!best || cost < best[0] || (cost === best[0] && sum < best[1]))
        best = [cost, sum];
      return;
    }
    const [a, b] = pairs[i],
      mid = (a + b) / 2;
    const lo = Math.max(earliest, ...cuts.filter((c) => c <= mid)),
      hi = Math.min(...cuts.filter((c) => c > mid));
    for (let x = lo; x + duration <= hi; x++) {
      for (let y = x + duration; y <= hi; y++) {
        if (locks.includes(i + 1) && (x !== a || y !== b)) continue;
        visit(
          i + 1,
          y + gap,
          Math.max(cost, Math.abs(x - a), Math.abs(y - b)),
          sum + (x - a) ** 2 + (y - b) ** 2,
        );
      }
    }
  }
  visit(0, 0, 0, 0);
  return best;
}
test("6,000 seeded cases agree with complete enumeration, including conflicts", () => {
  let seed = 87311,
    solved = 0;
  const rand = (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  for (let n = 0; n < 6000; n++) {
    const pairs = Array.from({ length: 1 + rand(3) }, () =>
      [rand(10), rand(10)].sort((a, b) => a - b),
    );
    const options = {
      duration: 1 + rand(3),
      gap: rand(3),
      cuts: rand(2) ? [1 + rand(9), 10] : [10],
      locks: pairs.map((_, i) => i + 1).filter(() => rand(4) === 0),
    };
    const best = oracle(pairs, options);
    if (!best) {
      assert.throws(() => run(pairs, options), /No fit|outside its shot/);
      continue;
    }
    solved++;
    const out = run(pairs, options);
    let sum = 0,
      worst = 0;
    for (const [i, r] of out.rows.entries()) {
      const [a, b] = pairs[i],
        { start, end } = r;
      assert.ok(
        Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 0 &&
          end - start >= options.duration,
      );
      if (i) assert.ok(start >= out.rows[i - 1].end + options.gap);
      if (options.locks.includes(i + 1)) assert.deepEqual([start, end], [a, b]);
      for (const cut of options.cuts)
        assert.ok(cut <= (a + b) / 2 ? start >= cut : end <= cut);
      sum += (start - a) ** 2 + (end - b) ** 2;
      worst = Math.max(worst, Math.abs(start - a), Math.abs(end - b));
    }
    assert.equal(out.radius, worst);
    assert.deepEqual([worst, sum], best);
  }
  assert.ok(solved > 1000 && solved < 5000);
});
