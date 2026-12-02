#!/usr/bin/env node
/*
  check-i18n.js — 英語・韓国語の訳が抜けている日本語の文字列を探す開発用チェッカー

  使い方(Node.js が入っていれば、追加インストールなしで動きます):
    node tools/check-i18n.js            # 抜けを一覧表示(抜けがあれば終了コード1)
    node tools/check-i18n.js --all      # 無視リストに入れたものも表示

  何を調べるか:
    app.js と index.html の中の、日本語を含む文字列(画面に出る可能性があるもの)が、
    locales/en.js と locales/ko.js の訳の表(__text)、または ja.js のキー訳に入っているか。
    入っていなければ、英語・韓国語の画面でその部分だけ日本語のまま残ります。

  誤検出(画面に出ない文字列、ユーザーのデータなど)は、tools/i18n-ignore.txt に1行ずつ書くと、
  以後は報告されません(「#」で始まる行はコメント)。
*/
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const JA = /[\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;

/* ---- JS の文字列リテラルを取り出す(コメント・正規表現は読み飛ばす簡易トークナイザ) ---- */
function extractStrings(src) {
  const out = [];
  let i = 0, prev = "";
  const n = src.length;
  const isRegexStart = () => prev === "" || /[(,=:\[!&|?{};+\-*%<>~^]/.test(prev) || /(return|typeof|case|in|of)$/.test(prev);
  function readTemplate() { // src[i] は ` の次。静的部分を集め、${ } の中は再帰的に読む
    let buf = "";
    while (i < n) {
      const c = src[i];
      if (c === "\\") { buf += src[i + 1] === "n" ? "\n" : src[i + 1]; i += 2; continue; }
      if (c === "`") { i++; out.push({ text: buf, html: true }); return; }
      if (c === "$" && src[i + 1] === "{") {
        out.push({ text: buf, html: true }); buf = ""; i += 2;
        let depth = 1;
        const start = i;
        while (i < n && depth > 0) { // ${ } の中身をトークン化して文字列だけ拾う
          const ch = src[i];
          if (ch === "{") depth++;
          else if (ch === "}") { depth--; if (!depth) break; }
          else if (ch === '"' || ch === "'") { i++; readQuoted(ch); continue; }
          else if (ch === "`") { i++; readTemplate(); continue; }
          i++;
        }
        i++; continue;
      }
      buf += c; i++;
    }
  }
  function readQuoted(q) {
    let buf = "";
    while (i < n) {
      const c = src[i];
      if (c === "\\") { const d = src[i + 1]; buf += d === "n" ? "\n" : d; i += 2; continue; }
      if (c === q) { i++; out.push({ text: buf, html: false }); return; }
      buf += c; i++;
    }
  }
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    if (c === '"' || c === "'") { i++; readQuoted(c); prev = c; continue; }
    if (c === "`") { i++; readTemplate(); prev = "`"; continue; }
    if (c === "/" && isRegexStart()) { // 正規表現リテラル
      i++; let inCls = false;
      while (i < n) { const ch = src[i]; if (ch === "\\") { i += 2; continue; } if (ch === "[") inCls = true; else if (ch === "]") inCls = false; else if (ch === "/" && !inCls) { i++; break; } else if (ch === "\n") break; i++; }
      while (/[a-z]/.test(src[i] || "")) i++;
      prev = "/"; continue;
    }
    if (!/\s/.test(c)) prev = (prev + c).slice(-8) && c;
    i++;
  }
  return out;
}

/* HTML 断片から、画面に出る日本語(テキスト・title/placeholder/aria-label)を取り出す */
function textsFromHtml(h) {
  const res = [];
  h.replace(/(title|placeholder|aria-label|alt)\s*=\s*"([^"]*)"/g, (_, a, v) => { res.push(v); return ""; });
  const noTags = h.replace(/<[^>]*>/g, "\u0000");
  noTags.split("\u0000").forEach((t) => res.push(t));
  return res;
}

function collect(app, html) {
  const set = new Map();
  const add = (t, where) => {
    t = t.replace(/\s+/g, " ").trim();
    if (!t || !JA.test(t)) return;
    if (t.length > 80 && /\{[^{}]*:[^{}]*;[^{}]*\}/.test(t)) return; // <style> の中身(CSS)は画面に出る文字ではない
    if (!set.has(t)) set.set(t, where);
  };
  const ATTR = /(title|placeholder|aria-label|alt)\s*=\s*"([^"]*)"/g;
  for (const s of extractStrings(app)) {
    // CSS の断片(中に日本語のコメントが入っていることがある)は画面に出る文字ではないので見ない
    if (!/<[a-z]/i.test(s.text) && /\{[^{}]*:[^{}]*;[^{}]*\}/.test(s.text)) continue;
    // title="…" などの属性は、タグの一部だけの文字列でも拾う
    let rest = s.text.replace(ATTR, (_, a, v) => { add(v, "app.js"); return " "; });
    if (s.html || /<[a-z]/i.test(rest)) textsFromHtml(rest).forEach((t) => add(t, "app.js"));
    else if (!/="/.test(rest)) rest.split("\n").forEach((t) => add(t, "app.js"));
  }
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
  textsFromHtml(body).forEach((t) => add(t, "index.html"));
  return set;
}

/* ---- 訳の表を読む ---- */
function loadLocale(name) {
  const win = { I18N_LOCALES: {} };
  new Function("window", read("locales/" + name + ".js"))(win);
  return win.I18N_LOCALES[name];
}
const ja = loadLocale("ja"), en = loadLocale("en"), ko = loadLocale("ko");
const jaValues = new Set(Object.values(ja).map((v) => v.replace(/\s+/g, " ").trim()));
const norm = (m) => new Set(Object.keys(m || {}).map((k) => k.replace(/\s+/g, " ").trim()));
const enKeys = norm(en.__text), koKeys = norm(ko.__text);

const ignorePath = path.join(__dirname, "i18n-ignore.txt");
const ignore = new Set(fs.existsSync(ignorePath) ? fs.readFileSync(ignorePath, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : []);
const showAll = process.argv.includes("--all");

const found = collect(read("app.js"), read("index.html"));
const missing = [];
for (const [t, where] of found) {
  // 動的な文字列「{name}」などを含むものは ja.js のキー訳で扱うのでここでは見ない
  if (jaValues.has(t)) continue;
  const inEn = enKeys.has(t), inKo = koKeys.has(t);
  if (inEn && inKo) continue;
  if (ignore.has(t) && !showAll) continue;
  missing.push({ t, where, en: inEn, ko: inKo });
}
// ja.js のキーが en/ko に揃っているか
const keyProblems = [];
for (const k of Object.keys(ja)) {
  if (!(k in en)) keyProblems.push("en.js に " + k + " がありません");
  if (!(k in ko)) keyProblems.push("ko.js に " + k + " がありません");
}
if (missing.length) {
  console.log("訳が抜けている可能性のある日本語: " + missing.length + " 件");
  for (const m of missing) console.log("  [" + (m.en ? "" : "en") + (m.en || m.ko ? "" : ",") + (m.ko ? "" : "ko") + "] " + JSON.stringify(m.t) + "  (" + m.where + ")");
}
if (keyProblems.length) { console.log("\nキーの不足:"); keyProblems.forEach((p) => console.log("  " + p)); }
if (!missing.length && !keyProblems.length) console.log("OK: 抜けは見つかりませんでした");
process.exit(missing.length || keyProblems.length ? 1 : 0);
