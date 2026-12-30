"use strict";
const fs = require("node:fs");
const { solve } = require("./cutgap.js");

function read(file) {
  return new TextDecoder("utf-8", { fatal: true }).decode(
    fs.readFileSync(file),
  );
}

try {
  const [input, output, config, ...rest] = process.argv.slice(2);
  if (!input || !output || rest.length)
    throw new Error("Usage: node cli.js input.srt output.srt [rules.json]");
  const rules = config ? JSON.parse(read(config)) : {};
  if (
    !rules ||
    typeof rules !== "object" ||
    Array.isArray(rules) ||
    Object.keys(rules).some(
      (k) => !["fps", "duration", "gap", "cuts", "locks"].includes(k),
    )
  )
    throw new Error(
      "Expected a rules object with only fps, duration, gap, cuts or locks.",
    );
  const { srt, ...report } = solve(read(input), rules);
  fs.writeFileSync(output, srt, { flag: "wx" });
  console.log(JSON.stringify(report));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
