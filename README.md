# Cutgap SRT

How far must the **worst** subtitle edge move to keep every cue inside its shot, give each line enough screen time and leave a minimum gap?

Cutgap solves that question for an existing SRT track. It retimes the whole track together and preserves dialogue, line breaks, numeric IDs and cue order. Use the offline desk for a visual pass or the Node CLI for a repeatable conform. Both run the same dependency-free JavaScript solver.

![The timing desk comparing five original and retimed cues across two cuts](desk.png)

## Try the five-line scene

Download and extract the repository, then open **index.html** in a modern browser. Nothing to install or serve. The sample opens at 25 fps. Gray bars show the original intervals, teal bars the proposed ones, and the vertical marks are shot cuts.

- Cue 3 originally spans frames 49–65. Its shot starts at 50. At 20 frames minimum duration it must end at 70 or later. That alone requires a shift of at least **5 frames**.
- Cutgap finds a schedule attaining that bound for all five cues. Cue 1 moves from 8–26 to 4–24 so the first two lines can share the available space.
- Lock cue 1. Its original length is only 18 frames. The desk reports the two-frame shortfall and disables export. Clear the lock to recover.
- Open your own UTF-8 SRT, check the frame rate, and enter shot boundaries if needed. Loading a file clears the sample cuts and locks. Review the result before exporting a new SRT.

## Batch use

Use Node.js 22 or newer. No package installation. Run from the extracted directory.

```sh
node cli.js platform.srt fixed.srt rules.json
node --test
```

The CLI creates a new file and prints one JSON object to stdout. It refuses to overwrite an existing file. Invalid input and impossible constraints exit with code 1 and a diagnostic on stderr. The report omits dialogue. It includes the minimum worst shift (`radius`), a binding prefix endpoint (`witness`, absent for radius zero), the number of moved cues and per-row original frames (`a`, `b`) and new frames (`start`, `end`).

The optional third argument is a JSON file. Here are the sample settings.

```json
{ "fps": "25", "duration": 20, "gap": 3, "cuts": [50, 100], "locks": [] }
```

| Field | CLI default | Meaning |
| --- | --- | --- |
| fps | 24 | Constant frame rate, 1–240. Use an integer or a string such as `"24000/1001"`. |
| duration | 20 | Minimum visible frames per cue, 1–100000. |
| gap | 2 | Minimum empty frames between cues, 0–100000. |
| cuts | [] | Positive zero-based frame indices where new shots start. Empty allows crossings. |
| locks | [] | 1-based block positions to freeze at their rounded frames. IDs printed in SRT may repeat. |

## Timing contract

SRT timestamps snap to the nearest frame, with exact halves going forward. Intervals are **[start, end)**. A cue belongs to the shot containing the midpoint of its two rounded edges. A midpoint exactly on a cut goes to the following shot. The solver can move a cue within that shot, never split or reorder it. The gap rule still applies across cuts. Export rounds frames back to the nearest millisecond. Even a locked or unmoved edge can change by a fraction of a frame in the SRT.

The primary objective minimizes the largest absolute endpoint shift on this grid. Among those schedules the solver minimizes the sum of squared endpoint shifts. For example, where two neighboring edges need four more frames of separation, an unconstrained pair shares the adjustment equally.

### Why the bound is exact

Subtract the cumulative required durations and gaps from all endpoints and their bounds. Feasible adjusted values must now be nondecreasing. Write `x` for the current adjusted target, `u` for its hard upper bound, `L` for the largest hard lower bound seen so far, and `X` for the largest target so far.

At shift budget `R`, the earliest reachable adjusted value is `max(L, X − R)`. It must be at most `min(u, x + R)`. If `L > u`, even an unlimited shift cannot fit the track. Otherwise the smallest feasible integer budget is the maximum over all endpoints of

```text
max(0, L − x, X − u, ceil((X − x) / 2))
```

Intersect each hard interval with that budget. Bounded isotonic regression pools adjacent blocks whose constrained means run backwards. Each pooled mean is clipped to the common interval. Rounding the fitted block levels to the nearest integer (ties earlier) preserves order and the integer bounds. The two optimization passes take linear time and space after shot assignment. Tests compare both objective values and infeasibility against full enumeration on 6,000 seeded small timelines.

## Scope

- Single-track, constant-frame-rate material only. Provide your own cuts. There is no video analysis, audio alignment, reading-speed model or delivery-standard certification.
- Up to 50,000 UTF-8 blocks, numeric IDs, two-digit hours, comma milliseconds, blank lines between cues. No timestamp styling or coordinates. Output uses LF line endings. Frame rates accept up to six numerator and five denominator digits.
- No video end time is inferred. The final shot extends to the last exportable frame in two-digit SRT time. Review late cues, especially when the input is crowded. A conflict describes the first impossible prefix, and there may be more.
- The desk draws up to 40 rows per page. Filtering changes the view only. Export always covers the complete track.

Designed around public subtitle editors’ discussions of [frame-based timing](https://github.com/SubtitleEdit/subtitleedit/issues/11084) and [cut-aware corrections](https://github.com/SubtitleEdit/subtitleedit/issues/4697). Sample dialogue and timing are fictional.

MIT · [License](LICENSE)
