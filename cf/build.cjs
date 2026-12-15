// 只生成游戏页面，保留 public/dev 的手工测试页。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = path.join(__dirname, '..', 'index.html');
const target = path.join(__dirname, 'public', 'index.html');
const html = fs.readFileSync(source);
assert.ok(html.length > 0, '游戏页面为空');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, html);
assert.ok(fs.readFileSync(target).equals(html), '发布页面与源码不一致');
console.log('已生成 cf/public/index.html');
