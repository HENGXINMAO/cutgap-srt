"use strict";
const sample =
  "1\n00:00:00,320 --> 00:00:01,040\nDid you hear that?\n\n2\n00:00:01,040 --> 00:00:01,920\nLast train.\n\n3\n00:00:01,960 --> 00:00:02,600\nWait.\nI left my ticket.\n\n4\n00:00:02,920 --> 00:00:04,160\nIt's in your hand.\n\n5\n00:00:04,000 --> 00:00:05,040\nOh.\n";

const $ = (id) => document.getElementById(id);
const size = 40;
let source = sample,
  inputName = "platform.srt",
  data,
  cues,
  rules,
  page = 0,
  ticket = 0;

function numbers(id) {
  const text = $(id).value.trim();
  if (!text) return [];
  return text.split(/[\s,]+/).map((s) => {
    if (!/^\d+$/.test(s))
      throw new Error(
        "Use whole frame or row numbers separated by commas or spaces.",
      );
    return Number(s);
  });
}
function signed(n) {
  return n > 0 ? "+" + n : String(n);
}

function render() {
  if (!data) return;
  const visible = data.rows
    .map((row, index) => ({ ...row, index }))
    .filter((row) => !$("changed").checked || row.moved);
  const pages = Math.max(1, Math.ceil(visible.length / size));
  page = Math.max(0, Math.min(pages - 1, page));
  const section = visible.slice(page * size, (page + 1) * size);
  $("page").textContent = page + 1 + " / " + pages;
  $("prev").disabled = page === 0;
  $("next").disabled = page >= pages - 1;
  $("rows").replaceChildren();
  $("rail").replaceChildren();
  $("first").textContent = "";
  $("last").textContent = "";
  if (!section.length) {
    const cell = $("rows").insertRow().insertCell();
    cell.colSpan = 7;
    cell.textContent = "No cues moved on the frame grid.";
    return;
  }
  const lo = Math.min(...section.map((r) => Math.min(r.a, r.start)));
  const hi = Math.max(...section.map((r) => Math.max(r.b, r.end)));
  $("first").textContent = "F " + lo;
  $("last").textContent = "F " + hi;
  function bar(a, b, kind, title) {
    const el = document.createElement("i");
    el.className = kind;
    el.style.left = ((a - lo) * 100) / (hi - lo) + "%";
    if (kind !== "cut") el.style.width = ((b - a) * 100) / (hi - lo) + "%";
    el.title = title;
    $("rail").append(el);
  }
  for (const { a, b, start, end, index, shot, lock, moved } of section) {
    const no = index + 1,
      row = $("rows").insertRow();
    const pin = document.createElement("input");
    pin.type = "checkbox";
    pin.checked = lock;
    pin.setAttribute("aria-label", "Lock cue " + no);
    pin.onchange = () => {
      const set = new Set(rules.locks);
      if (pin.checked) set.add(no);
      else set.delete(no);
      $("locks").value = [...set].sort((a, b) => a - b).join(", ");
      refresh();
    };
    row.insertCell().append(pin);
    const fields = [
      no,
      cues[index].text,
      shot,
      a + "–" + b,
      start + "–" + end,
      signed(start - a) + " / " + signed(end - b),
    ];
    fields.forEach((value, i) => {
      const cell = row.insertCell();
      cell.textContent = value;
      if (i !== 1) cell.className = "num";
      if (i === 5 && moved) cell.classList.add("shift");
    });
    bar(a, b, "old", "#" + no + " · " + a + "–" + b);
    bar(start, end, "new", "#" + no + " · " + start + "–" + end);
  }
  for (const f of new Set(rules.cuts))
    if (f >= lo && f < hi) bar(f, f, "cut", "Cut " + f);
}
function inactive(title, note) {
  data = null;
  $("compare").hidden = true;
  $("save").disabled = true;
  $("result").className = "error";
  $("result").textContent = title;
  $("note").textContent = note;
}
function refresh() {
  if (source === null) return;
  try {
    rules = {
      fps: $("fps").value.trim(),
      duration: $("duration").valueAsNumber,
      gap: $("gap").valueAsNumber,
      cuts: numbers("cuts"),
      locks: numbers("locks"),
    };
    cues = Cutgap.parse(source);
    data = Cutgap.solve(source, rules);
    $("result").className = "";
    $("result").textContent =
      "Smallest possible max shift · " + data.radius + " fr";
    $("note").textContent =
      data.changed +
      " of " +
      cues.length +
      " cues moved" +
      (data.witness ? " · Bound set at " + data.witness : "") +
      " · End frames excluded";
    $("compare").hidden = false;
    $("save").disabled = false;
    render();
  } catch (error) {
    inactive("Cannot retime", error.message);
    if ($("locks").value.trim()) {
      const button = document.createElement("button");
      button.textContent = "Clear locks";
      button.onclick = () => {
        $("locks").value = "";
        refresh();
      };
      $("note").append(" ", button);
    }
  }
}
function load(text, name) {
  source = text;
  inputName = name;
  page = 0;
  $("name").textContent = name;
  $("locks").value = "";
  $("changed").checked = false;
  refresh();
}
$("reset").onclick = () => {
  ticket++;
  $("fps").value = "25";
  $("duration").value = "20";
  $("gap").value = "3";
  $("cuts").value = "50, 100";
  load(sample, "platform.srt");
};
$("open").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  const current = ++ticket;
  $("file").value = "";
  source = null;
  $("name").textContent = file.name;
  inactive("Reading file…", "");
  try {
    const content = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    if (current !== ticket) return;
    $("cuts").value = "";
    load(content, file.name);
  } catch (error) {
    if (current === ticket) inactive("Cannot read UTF-8 file", error.message);
  }
};
$("save").onclick = () => {
  if (!data) return;
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([data.srt], { type: "application/x-subrip;charset=utf-8" }),
  );
  link.href = url;
  link.download = inputName.replace(/\.srt$/i, "") + ".cutgap.srt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
document.querySelector(".rules").addEventListener("input", refresh);
$("changed").onchange = () => {
  page = 0;
  render();
};
$("prev").onclick = () => {
  page--;
  render();
};
$("next").onclick = () => {
  page++;
  render();
};
refresh();
