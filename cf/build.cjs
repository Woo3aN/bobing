// 同步内联，保留脚本的执行顺序、全局作用域和 file:// 单文件入口。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const used = new Set();
const read = name => fs.readFileSync(path.join(src, name), 'utf8');
const html = read('page.html').replace(/^<!-- inline: ([a-z0-9-]+\.(?:js|css)) -->\n/gm, (_, name) => {
  assert(!used.has(name), '重复内联 ' + name);
  used.add(name);
  const content = read(name);
  assert(content.trim(), '空文件 ' + name);
  return content;
});
assert(!html.includes('<!-- inline:'), '模板占位符有误');
assert.deepEqual([...used].sort(), fs.readdirSync(src).filter(f => /\.(js|css)$/.test(f)).sort());
assert(used.size > 0, '缺少内联资源');
const page = path.join(root, 'index.html');
const target = path.join(__dirname, 'public', 'index.html');
if (process.argv.includes('--check')) {
  assert(fs.readFileSync(page).equals(Buffer.from(html)), '请运行 npm --prefix cf run build 并提交 index.html');
} else {
  // Worker 和前端使用同一份判奖逻辑。
  fs.writeFileSync(path.join(__dirname, 'src', 'rules.generated.mjs'),
    read('config.js') + '\n' + read('rules.js') + '\nexport { evaluate, QUOTA_DEFAULT };\n');
  fs.writeFileSync(page, html);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
  assert(fs.readFileSync(target).equals(fs.readFileSync(page)), '发布页面与源码不一致');
  console.log('已生成 index.html 和 cf/public/index.html');
}
