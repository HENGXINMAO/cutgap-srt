"use strict";

const Cutgap = (() => {
  function check(ok, message) {
    if (!ok) throw new Error(message);
  }

  function rate(fps) {
    check(typeof fps === "string" || Number.isInteger(fps), "Invalid fps.");
    const m = /^([1-9]\d{0,5})(?:\/([1-9]\d{0,4}))?$/.exec(String(fps));
    check(m, "Enter an integer or a ratio such as 24000/1001.");
    const p = Number(m[1]),
      q = Number(m[2] || 1);
    check(p >= q && p <= q * 240, "Frame rate must be 1–240 fps.");
    const toFrame = (ms) => Math.floor((ms * p + 500 * q) / (1000 * q));
    const toMs = (frame) => Math.floor((2000 * frame * q + p) / (2 * p));
    return {
      toFrame,
      toMs,
      last: Math.floor((719999999 * p - 1) / (2000 * q)),
    };
  }

  function timeMs(stamp) {
    const [h, m, s, ms] = stamp.split(/[:,]/).map(Number);
    return ((h * 60 + m) * 60 + s) * 1000 + ms;
  }

  function format(ms) {
    const pad = (n, digits = 2) => String(n).padStart(digits, "0");
    return (
      [
        Math.floor(ms / 3600000),
        Math.floor(ms / 60000) % 60,
        Math.floor(ms / 1000) % 60,
      ]
        .map((n) => pad(n))
        .join(":") +
      "," +
      pad(ms % 1000, 3)
    );
  }

  function parse(text) {
    check(
      typeof text === "string" && !text.includes("\0"),
      "Expected a UTF-8 SRT file.",
    );
    const blocks = text
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .replace(/^\n+|\n+$/g, "")
      .split(/\n(?:[ \t]*\n)+/);
    check(blocks.length <= 50000, "At most 50,000 cues.");
    return blocks.map((block, i) => {
      const [id, timing, ...lines] = block.split("\n");
      const match =
        /^(\d\d:[0-5]\d:[0-5]\d,\d{3})[ \t]+-->[ \t]+(\d\d:[0-5]\d:[0-5]\d,\d{3})[ \t]*$/.exec(
          timing,
        );
      check(
        /^\d+$/.test(id) &&
          match &&
          lines.join("").trim() &&
          !lines.some((l) => /^\d\d:\d\d:\d\d,\d{3}\s+-->/.test(l)),
        "Check SRT formatting and blank lines at cue " + (i + 1) + ".",
      );
      const start = timeMs(match[1]),
        end = timeMs(match[2]);
      check(end >= start, "End before start at cue " + (i + 1) + ".");
      return { id, start, end, text: lines.join("\n") };
    });
  }

  function list(values, min, max, label) {
    check(
      Array.isArray(values) &&
        values.every((n) => Number.isSafeInteger(n) && n >= min && n <= max),
      label + " must be whole numbers from " + min + " to " + max + ".",
    );
    return [...new Set(values)].sort((a, b) => a - b);
  }

  // After removing the cumulative duration and gap, endpoints must be
  // nondecreasing. A radius R clips every allowed interval to [x-R,x+R].
  function project(points) {
    let low = -Infinity,
      highTarget = -Infinity,
      cause,
      radius = 0,
      witness;
    for (const pt of points) {
      const { x, l, u, key } = pt;
      if (l > low) {
        low = l;
        cause = key;
      }
      if (low > u)
        throw new Error(
          "No fit at " +
            key +
            ". After " +
            cause +
            " the schedule needs " +
            (low - u) +
            " more frame(s). Check cuts, locks and spacing.",
        );
      highTarget = Math.max(highTarget, x);
      // max(low, highTarget-R) <= min(u, x+R)
      const bound = Math.max(
        low - x,
        highTarget - u,
        Math.ceil((highTarget - x) / 2),
      );
      if (bound > radius) {
        radius = bound;
        witness = key;
      }
    }

    // Bounded pool-adjacent-violators. A merged block has one least-squares
    // optimum, the mean clipped to the intersection of its hard intervals.
    const stack = [];
    for (const { x, l, u } of points) {
      let b = {
        n: 1,
        sum: x,
        lo: Math.max(l, x - radius),
        hi: Math.min(u, x + radius),
      };
      for (;;) {
        b.value = Math.min(b.hi, Math.max(b.lo, b.sum / b.n));
        const a = stack.at(-1);
        if (!a || a.value <= b.value) break;
        stack.pop();
        b = {
          n: a.n + b.n,
          sum: a.sum + b.sum,
          lo: Math.max(a.lo, b.lo),
          hi: Math.min(a.hi, b.hi),
        };
        check(b.lo <= b.hi, "Inconsistent projection bounds.");
      }
      stack.push(b);
    }
    let index = 0;
    for (const block of stack) {
      const rounded = Math.ceil(block.value - 0.5);
      for (let i = 0; i < block.n; i++) {
        const pt = points[index++];
        pt.frame = rounded + pt.offset;
      }
    }
    return { radius, witness };
  }

  function solve(
    source,
    { fps = "24", duration = 20, gap = 2, cuts = [], locks = [] } = {},
  ) {
    const cues = parse(source),
      clock = rate(fps);
    list([duration], 1, 100000, "Minimum duration");
    list([gap], 0, 100000, "Minimum gap");
    const boundaries = [
      0,
      ...list(cuts, 1, clock.last - 1, "Cuts"),
      clock.last,
    ];
    const pinned = new Set(list(locks, 1, cues.length, "Locked cue numbers"));
    const points = [];
    const tracks = cues.map(({ start, end }, i) => {
      const a = clock.toFrame(start),
        b = clock.toFrame(end);
      const mid = Math.floor((a + b) / 2);
      let left = 0,
        right = boundaries.length - 1;
      while (right - left > 1) {
        const m = (left + right) >> 1;
        if (boundaries[m] <= mid) left = m;
        else right = m;
      }
      const lock = pinned.has(i + 1);
      function add(frame, offset, side) {
        const key = "cue " + (i + 1) + " " + side;
        const lo = boundaries[left],
          hi = boundaries[right];
        check(
          !lock || (frame >= lo && frame <= hi),
          "Locked " + key + " falls outside its shot.",
        );
        points.push({
          key,
          offset,
          x: frame - offset,
          l: (lock ? frame : lo) - offset,
          u: (lock ? frame : hi) - offset,
        });
      }
      const base = i * (duration + gap);
      add(a, base, "start");
      add(b, base + duration, "end");
      return { a, b, shot: left + 1, lock };
    });
    const { radius, witness } = project(points);
    const rows = tracks.map((track, i) => {
      const start = points[2 * i].frame,
        end = points[2 * i + 1].frame;
      return {
        ...track,
        start,
        end,
        moved: start !== track.a || end !== track.b,
      };
    });
    const stamp = (f) => format(clock.toMs(f));
    const srt =
      cues
        .map(({ id, text }, i) =>
          [id, stamp(rows[i].start) + " --> " + stamp(rows[i].end), text].join(
            "\n",
          ),
        )
        .join("\n\n") + "\n";
    return {
      radius,
      witness,
      changed: rows.filter((row) => row.moved).length,
      rows,
      srt,
    };
  }
  return { solve, parse, rate };
})();

if (typeof module !== "undefined") module.exports = Cutgap;
