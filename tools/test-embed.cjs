// 用独立临时页面模拟 H5 的 Base64 → iframe.srcdoc，或传入本地报告路径测试实际启动按钮。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bobing-embed-'));
const chrome = process.env.CHROME || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const encoded = fs.readFileSync(path.join(__dirname, '../index.html')).toString('base64');
const shell = process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') :
  `<!doctype html><meta charset="utf-8"><button id="launch"></button>
  <dialog id="playbox"><iframe></iframe></dialog>
  <script>
    document.querySelector('#launch').onclick = () => {
      document.querySelector('iframe').srcdoc = new TextDecoder().decode(
        Uint8Array.from(atob('${encoded}'), c => c.charCodeAt(0)));
      document.querySelector('#playbox').showModal();
    };
  </script>`;
const probe = `<script>
  window.addEventListener('load', () => {
    const frame = document.querySelector('#playbox iframe');
    frame.addEventListener('load', () => {
      const w = frame.contentWindow;
      const game = w.__game;
      game.newGame({players:[{name:'A'}, {name:'B'}], fast:true});
      const dice = [1,2,3,4,5,6];
      game.rollForced(dice);
      if (game.state().rollCount === 1 && game.evaluate(dice).key === 'duiTang'
          && !w.__errors.length && document.querySelector('#playbox').open)
        document.documentElement.dataset.embed = 'passed';
    }, {once:true});
    document.querySelector('#launch').click();
  }, {once:true});
</script>`;
try {
  const file = path.join(dir, 'embed.html');
  fs.writeFileSync(file, shell + probe);
  const result = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--mute-audio',
    '--user-data-dir=' + path.join(dir, 'profile'), '--virtual-time-budget=5000',
    '--dump-dom', pathToFileURL(file).href],
    { encoding:'utf8', timeout:30000, maxBuffer:32*1024*1024, windowsHide:true });
  if (result.error) throw result.error;
  if (result.status !== 0 || !/<html[^>]* data-embed="passed"/.test(result.stdout))
    throw Error('H5 嵌入或掷骰验证失败：' + result.status + ' ' + result.stderr.slice(-500));
  console.log('H5 嵌入、开局、掷骰、对堂判定通过');
} finally {
  fs.rmSync(dir, {recursive:true, force:true, maxRetries:3});
}
