#!/usr/bin/env node
/*
  bump-version.js — 公開前に実行して、「古いファイルが残って更新が反映されない」ことを防ぎます。

    node tools/bump-version.js

  やること:
    ・index.html の「?v=…」(styles.css / i18n.js / app.js / locales/*.js の読み込み)を、今の日時の番号に更新
    ・app.js の APP_VERSION も同じ番号に更新(設定画面の一番下に「Version …」と出ます)
  公開したあと、設定画面のバージョンを見れば、新しいファイルが読み込まれているか、すぐ確認できます。
*/
"use strict";
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const d = new Date();
const p2 = (n) => String(n).padStart(2, "0");
const v = "" + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes());

const idxPath = path.join(root, "index.html");
let idx = fs.readFileSync(idxPath, "utf8");
const n1 = (idx.match(/\?v=[0-9A-Za-z._-]+/g) || []).length;
idx = idx.replace(/\?v=[0-9A-Za-z._-]+/g, "?v=" + v);
fs.writeFileSync(idxPath, idx);

const appPath = path.join(root, "app.js");
let app = fs.readFileSync(appPath, "utf8");
const had = /const APP_VERSION="[^"]*"/.test(app);
app = app.replace(/const APP_VERSION="[^"]*"/, 'const APP_VERSION="' + v + '"');
fs.writeFileSync(appPath, app);

console.log("バージョンを " + v + " にしました(index.html: " + n1 + " 件" + (had ? "、app.js: APP_VERSION" : "") + ")");
