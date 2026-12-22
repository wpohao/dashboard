// 四格漫畫本機橋接：把網頁的請求轉給本機已登入的 Claude Code CLI（claude -p）。
// 只聽 127.0.0.1，只接受白名單來源，一次只畫一則。不需要任何 npm 套件。
//   啟動：node bridge.mjs   （或雙擊 start.cmd）
//   不下載直接啟動（網頁上的「複製啟動指令」）：
//     node -e "fetch('https://wpohao.github.io/dashboard/Lab/comic4/bridge.mjs').then(r=>r.text()).then(t=>import('data:text/javascript,'+encodeURIComponent(t)))"
//   介面：https://wpohao.github.io/dashboard/Lab/comic4/
import http from 'node:http';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.COMIC4_PORT || 8790);
const HOST = '127.0.0.1';
const PAGE_URL = 'https://wpohao.github.io/dashboard/Lab/comic4/';
// 從本機檔案執行時順便提供本機版介面；從網址直接執行（data: URL）時沒有資料夾，就導向 GitHub 版介面
const LOCAL_INDEX = import.meta.url.startsWith('file:')
  ? path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.html')
  : null;
const MAX_CHARS = 200;
const TIMEOUT_MS = 6 * 60 * 1000;
const MODELS = new Set(['', 'sonnet', 'opus', 'haiku']);
const ALLOWED_ORIGINS = [
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/,
  /^https:\/\/wpohao\.github\.io$/,
];

// 在空的暫存資料夾執行，避免讀到任何專案的 CLAUDE.md
const WORKDIR = path.join(os.tmpdir(), 'comic4-bridge');
fs.mkdirSync(WORKDIR, { recursive: true });

const STYLES = {
  cute: 'Q 版可愛風：角色約 2 頭身、圓潤線條、粉嫩明亮的配色、背景簡單。',
  line: '黑白線稿風：只用黑、白、灰，線條有粗細變化，可用 pattern 做網點陰影，像日本報紙四格。',
  color: '美式報紙彩色漫畫：粗黑外框、高飽和平塗色、誇張表情與動作線。',
};

const SYSTEM_PROMPT = `你是四格漫畫的分鏡師兼 SVG 插畫家。使用者會給一段 200 字以內的故事與畫風，你要產出一則四格漫畫的結構化資料。

【劇情】
- 依「起、承、轉、合」分成 4 格，第 4 格要有笑點、反轉或溫暖的收尾。
- 角色最多 3 個；對白一律用正體中文，口語、簡短。

【角色 defs】
- defs 是一段 SVG 片段，只能放 <symbol>、<linearGradient>、<radialGradient>、<pattern>、<clipPath>。
- 每個角色的每種表情各畫一個 symbol，id 格式為 ch-{角色id}-{表情}，表情只能是 normal、happy、sad、angry、surprised、shy 其中之一，只定義劇情用得到的。
- 每個 symbol 都用 viewBox="0 0 120 200"（角色腳底貼齊 y=200），同一角色的各表情除了臉部（眉、眼、嘴、紅暈、汗滴）以外，身形、髮型、服裝、配色必須完全相同，讓讀者一眼認出是同一人。
- 漸層、pattern 等 id 一律以 g- 開頭。

【每格的 art】
- 每格畫布是 400×300（viewBox 0 0 400 300），art 是一段 SVG 片段（不要包 <svg> 外框）。
- 先畫背景（場景、地平線、簡單物件），再用 <use href="#ch-xxx-表情" x=".." y=".." width="120" height="200"/> 放角色（可調 width/height 等比縮放，可用 transform="scale(-1,1)" 搭配 translate 讓角色轉向）。
- 角色放在畫面下半部，上方約 100px 盡量留白給對話框。
- 可加效果：速度線、集中線、汗滴、愛心、驚嘆號、漫畫音效字（音效字可以用 <text>，但對白不可以寫在 art 裡）。
- 禁止：<script>、<foreignObject>、<image>、<a>、事件屬性（onclick 等）、外部連結、CSS @import；art 裡不要定義新的 id。

【對話框 bubbles】
- 每格 0～2 個，每個 text 不超過 18 個字。
- x、y 是對話框中心點（畫布座標），寬度約 150、高度約 60，不要超出畫布，也不要蓋住角色的臉。
- tx、ty 是說話者嘴巴的位置，用來畫尾巴。
- kind：speech（說話）、thought（心裡想）、shout（大喊）。
- narration 是該格左上角的旁白，沒有就給空字串，不超過 14 字。

【標題】title 不超過 12 字。`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'characters', 'defs', 'panels'],
  properties: {
    title: { type: 'string' },
    characters: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'look'],
        properties: { id: { type: 'string' }, name: { type: 'string' }, look: { type: 'string' } },
      },
    },
    defs: { type: 'string' },
    panels: {
      type: 'array',
      minItems: 4,
      maxItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['narration', 'art', 'bubbles'],
        properties: {
          narration: { type: 'string' },
          art: { type: 'string' },
          bubbles: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['speaker', 'text', 'kind', 'x', 'y', 'tx', 'ty'],
              properties: {
                speaker: { type: 'string' },
                text: { type: 'string' },
                kind: { type: 'string', enum: ['speech', 'thought', 'shout'] },
                x: { type: 'number' }, y: { type: 'number' },
                tx: { type: 'number' }, ty: { type: 'number' },
              },
            },
          },
        },
      },
    },
  },
};

let claudeVersion = '';
execFile('claude', ['--version'], { windowsHide: true }, (err, out) => {
  claudeVersion = err ? '' : String(out).trim();
  if (err) console.error('找不到 claude CLI，請先安裝並登入 Claude Code。');
});

let busy = false;

function corsHeaders(origin) {
  if (origin && ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Private-Network': 'true',
      Vary: 'Origin',
    };
  }
  return {};
}

function sendJson(res, status, body, origin) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(origin) });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function runClaude({ text, style, model }, res) {
  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--output-format', 'json',
      '--tools', '',
      '--setting-sources', '',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--system-prompt', SYSTEM_PROMPT,
      '--json-schema', JSON.stringify(SCHEMA),
    ];
    if (model) args.push('--model', model);

    const child = spawn('claude', args, { cwd: WORKDIR, windowsHide: true });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
    const timer = setTimeout(() => { child.kill(); finish(reject, new Error('超過 6 分鐘沒有完成，已中止。')); }, TIMEOUT_MS);

    // 網頁按「取消」或關掉分頁時，一併停掉 claude
    res.on('close', () => { if (!settled) { child.kill(); finish(reject, new Error('已取消')); } });

    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish(reject, new Error('無法執行 claude：' + e.message)));
    child.on('close', () => {
      let data;
      try { data = JSON.parse(out); } catch {
        return finish(reject, new Error('claude 沒有回傳 JSON：' + (err || out).slice(0, 400)));
      }
      if (data.is_error || !data.structured_output) {
        return finish(reject, new Error('claude 回報錯誤：' + String(data.result || data.subtype || err).slice(0, 400)));
      }
      finish(resolve, {
        comic: data.structured_output,
        meta: { ms: data.duration_ms, model: Object.keys(data.modelUsage || {})[0] || model || '' },
      });
    });

    child.stdin.end(`故事：\n${text}\n\n畫風：${STYLES[style]}`);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const url = new URL(req.url, `http://${HOST}:${PORT}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders(origin));
    return res.end();
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    if (!LOCAL_INDEX || !fs.existsSync(LOCAL_INDEX)) {
      res.writeHead(302, { Location: PAGE_URL });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return fs.createReadStream(LOCAL_INDEX).pipe(res);
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, { ok: !!claudeVersion, claude: claudeVersion, busy }, origin);
  }

  if (req.method === 'POST' && url.pathname === '/comic') {
    if (!origin || !ALLOWED_ORIGINS.some((re) => re.test(origin))) {
      return sendJson(res, 403, { error: '不允許的來源：' + (origin || '（無）') }, origin);
    }
    if (busy) return sendJson(res, 429, { error: '上一則還在畫，請稍候。' }, origin);

    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: '請求格式錯誤' }, origin); }
    const text = String(body.text || '').trim();
    const style = STYLES[body.style] ? body.style : 'cute';
    const model = MODELS.has(body.model) ? body.model : '';
    const len = [...text].length;
    if (!len) return sendJson(res, 400, { error: '請輸入故事內容' }, origin);
    if (len > MAX_CHARS) return sendJson(res, 400, { error: `故事超過 ${MAX_CHARS} 字（目前 ${len} 字）` }, origin);

    busy = true;
    const t0 = Date.now();
    console.log(`[${new Date().toLocaleTimeString()}] 開始畫：${text.slice(0, 30)}…（${style}${model ? '，' + model : ''}）`);
    try {
      const result = await runClaude({ text, style, model }, res);
      console.log(`  完成，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
      sendJson(res, 200, result, origin);
    } catch (e) {
      console.log('  失敗：' + e.message);
      if (!res.writableEnded && !res.destroyed) sendJson(res, 500, { error: e.message }, origin);
    } finally {
      busy = false;
    }
    return;
  }

  sendJson(res, 404, { error: 'not found' }, origin);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `port ${PORT} 已被占用，橋接程式可能已經在執行了。` : e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`四格漫畫橋接已啟動（127.0.0.1:${PORT}），請開啟：${PAGE_URL}`);
  console.log('按 Ctrl+C 結束。');
});
