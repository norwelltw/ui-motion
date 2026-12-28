// The method only names what exists, and carries nothing private.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const skill = fileURLToPath(new URL("../skills/ui-motion/", import.meta.url)), read = (f) => readFileSync(join(skill, f), "utf8");
const list = (d, ext) => readdirSync(join(skill, d)).filter((f) => f.endsWith(ext)).map((f) => `${d}/${f}`);
const pages = ["SKILL.md", "kit/SHOTS.md", ...list("references", ".md")];
const kit = list("kit", ".js").map(read).join("\n");
const MADE = new Set(["kit/brand.css"]); // written by scripts/brand.py

test("frontmatter: a name, and a description under 1024 characters that says when", () => {
  const [, name, description] = read("SKILL.md").match(/^---\nname: (.+)\ndescription: (.+)\n---/);
  assert.equal(name, "ui-motion");
  assert.ok(description.startsWith("Use when") && description.length <= 1024, `${description.length}`);
});

for (const page of pages) test(`${page} names existing files, functions and options`, () => {
  const text = read(page), missing = [];
  for (const [, f] of text.matchAll(/\b((?:references|scripts|kit|examples)\/[\w./-]*\w)/g)) if (!MADE.has(f) && !existsSync(join(skill, f))) missing.push(f);
  for (const [, f] of text.matchAll(/`(k[A-Z]\w+)/g)) if (!new RegExp(`\\b${f}\\s*[=(]`).test(kit)) missing.push(f);
  for (const [, f] of text.matchAll(/\bF\.(\w+)/g)) if (!new RegExp(`\\b${f}\\s*[(:,]`).test(read("kit/matter.js"))) missing.push(`F.${f}`);
  for (const [, f, rest] of text.matchAll(/(?:python3|node|bash) (scripts\/[\w.]+)([^\n`]*)/g))
    for (const [o] of rest.split("#")[0].matchAll(/--[a-z-]+/g)) if (existsSync(join(skill, f)) && !read(f).includes(o)) missing.push(`${f} ${o}`);
  assert.deepEqual([...new Set(missing)], []);
});

test("every reference is reached from SKILL.md", () => {
  const seen = new Set(), walk = (page) => { for (const [f] of read(page).matchAll(/[\w-]+\.md/g)) { const p = `references/${f}`; if (existsSync(join(skill, p)) && !seen.has(p)) { seen.add(p); walk(p); } } };
  walk("SKILL.md");
  assert.deepEqual(list("references", ".md").filter((p) => !seen.has(p)), []);
});

test("no path of the author's computer", () => {
  for (const f of readdirSync(skill, { recursive: true })) if (/\.(md|m?js|py|sh|html|css|json|txt)$/.test(f)) assert.ok(!/\/Users\/|\/private\/tmp|\/home\/[a-z]/.test(read(f)), f);
});
