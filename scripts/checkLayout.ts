// 화면 배치 점검 (npm run check:layout, D-122 ①·D-125). 빌드 결과를 로컬 Chrome으로 여러 창 크기에서 열어
// 넘침(문서·게임 화면 스크롤, 가로 스크롤), 최대 너비, 결과 화면 패널 잘림을 확인한다. CI에서는 돌리지 않는다.
// 먼저 npm run build. Chrome 위치는 CHROME_PATH(없으면 macOS 기본 위치).
// 예: npm run build && npm run check:layout -- --sizes 1280x600,2560x1440

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    sizes: { type: 'string', default: '1280x600,1366x650,1280x720,1440x900,1920x1080,2560x1440' },
    seed: { type: 'string', default: '20261222' },
  },
});
const sizes = values.sizes.split(',').map((s) => s.split('x').map(Number) as [number, number]);
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const APP_PORT = 4180;
const DEBUG_PORT = 9230;
const BASE = `http://localhost:${APP_PORT}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(what: string, get: () => Promise<T | null>, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await get().catch(() => null);
    if (v) return v;
    await sleep(200);
  }
  throw new Error(`${what}: ${timeoutMs / 1000}초 안에 준비되지 않음`);
}

/** DevTools 프로토콜 최소 클라이언트 */
interface Reply {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

class Page {
  private id = 0;
  private pending = new Map<number, (msg: Reply) => void>();
  private readonly ws: WebSocket;
  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(String(e.data)) as Reply;
      if (msg.id !== undefined) this.pending.get(msg.id)?.(msg);
    });
  }
  static async open(): Promise<Page> {
    const targets = await waitFor('Chrome', async () => {
      const list = (await (await fetch(`http://localhost:${DEBUG_PORT}/json/list`)).json()) as {
        type: string;
        webSocketDebuggerUrl: string;
      }[];
      return list.find((t) => t.type === 'page') ?? null;
    });
    const ws = new WebSocket(targets.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    return new Page(ws);
  }
  send(method: string, params: object = {}): Promise<unknown> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, (msg) => {
        this.pending.delete(id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval<T>(expression: string): Promise<T> {
    const res = (await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as { result: { value: T }; exceptionDetails?: { text: string } };
    if (res.exceptionDetails)
      throw new Error(`${res.exceptionDetails.text}: ${expression.slice(0, 80)}`);
    return res.result.value;
  }
  async goto(path: string) {
    await this.send('Page.navigate', { url: BASE + path });
    await sleep(300);
  }
  /** 보이는 글자가 text인 버튼을 누른다 */
  click(text: string, within = 'document') {
    return this.eval<boolean>(`(() => { const b = [...${within}.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled);
      if (!b) return false; b.click(); return true; })()`);
  }
  close() {
    this.ws.close();
  }
}

// 페이지에서 재는 값: 문서 스크롤, 게임 화면 스크롤(PlayPage 바탕), 보이는 글자의 좌우 범위, 최대 너비 토큰
const MEASURE = `(() => {
  const d = document.documentElement;
  const play = document.querySelector('[aria-label="코인 목록"]')?.closest('div[class*="_play_"]');
  let l = Infinity, r = 0;
  for (const e of document.querySelectorAll('#root *')) {
    if (e.children.length || !e.textContent.trim()) continue;
    const b = e.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) { l = Math.min(l, b.left); r = Math.max(r, b.right); }
  }
  return {
    docV: d.scrollHeight - d.clientHeight, docH: d.scrollWidth - d.clientWidth,
    playV: play ? play.scrollHeight - play.clientHeight : 0,
    textWidth: Math.round(r - l),
    max: parseFloat(getComputedStyle(d).getPropertyValue('--size-content-max')),
  };
})()`;

type Measure = { docV: number; docH: number; playV: number; textWidth: number; max: number };
type Row = { size: string; screen: string; problems: string[] };
const rows: Row[] = [];

function judge(size: string, screen: string, m: Measure, extra: string[] = []) {
  const problems = [...extra];
  if (m.docV > 0) problems.push(`문서 세로 스크롤 ${m.docV}px`);
  if (m.docH > 0) problems.push(`가로 스크롤 ${m.docH}px`);
  if (m.playV > 0) problems.push(`게임 화면 세로 스크롤 ${m.playV}px`);
  if (m.textWidth > m.max) problems.push(`내용 폭 ${m.textWidth}px > 최대 ${m.max}px`);
  rows.push({ size, screen, problems });
}

async function checkSize(page: Page, w: number, h: number) {
  const size = `${w}x${h}`;
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await page.goto('/');
  await waitFor('S-02', () => page.eval<boolean>(`!!document.querySelector('main')`));
  judge(size, 'S-02 메인', await page.eval<Measure>(MEASURE));

  await page.goto(`/play?seed=${values.seed}`);
  await waitFor('시작 안내', () => page.eval<boolean>(`!!document.querySelector('[role=dialog]')`));
  const intro = await page.eval<{ top: number; bottom: number }>(
    `(() => { const r = document.querySelector('[role=dialog]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()`,
  );
  judge(
    size,
    '시작 안내',
    await page.eval<Measure>(MEASURE),
    intro.top < 0 || intro.bottom > h ? ['창이 화면 밖으로 나감'] : [],
  );

  await page.click('차트 먼저 보기');
  await sleep(500);
  judge(size, 'S-04 게임', await page.eval<Measure>(MEASURE));

  // 두 코인을 사고 빠르게 몇 캔들 진행한 뒤 그만둔다 (결과 화면에 그래프·카드가 나오게)
  for (const i of [0, 4]) {
    await page.eval(`document.querySelectorAll('[aria-label="코인 목록"] button')[${i}].click()`);
    await page.eval(`(() => { const inp = [...document.querySelectorAll('[aria-label="주문"] input')].pop();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, '3000000');
      inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.eval(
      `[...document.querySelectorAll('[aria-label="주문"] button')].find((b) => / 매수$/.test(b.textContent.trim()))?.click()`,
    );
    await sleep(150);
  }
  await page.eval('window.__checkLayoutSpeed(40)');
  await page.click('▶ 재생');
  await sleep(2000);
  await page.eval(
    `[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('그대로 보유'))?.click()`,
  );
  await page.eval('window.__checkLayoutSpeed(1)');
  await page.click('그만두기');
  await waitFor('S-04b', () =>
    page.eval<boolean>(`!!document.querySelector('[role=alertdialog]')`),
  );
  judge(size, 'S-04b 그만두기', await page.eval<Measure>(MEASURE));
  await page.click('그만두기', `document.querySelector('[role=alertdialog]')`);

  // 결과 화면: 눌러서 연출을 건너뛰고, 그래프 패널 안 요소가 패널 밖으로 나가는지 본다
  await waitFor('S-05', () => page.eval<boolean>(`!!document.querySelector('main > section')`));
  await page.eval(`document.querySelector('main').click()`);
  await sleep(800);
  const clipped = await page.eval<
    string[]
  >(`(() => { const board = document.querySelector('main > section'); const b = board.getBoundingClientRect();
    return [...board.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > b.bottom + 1; })
      .map((e) => e.tagName.toLowerCase() + ' "' + e.textContent.trim().slice(0, 20) + '" ' + Math.round(e.getBoundingClientRect().bottom - b.bottom) + 'px'); })()`);
  judge(
    size,
    'S-05 결과',
    await page.eval<Measure>(MEASURE),
    clipped.length ? [`그래프 패널 밖으로 나감: ${clipped.join(' / ')}`] : [],
  );

  await page.goto('/records');
  await waitFor('S-06', () =>
    page.eval<boolean>(`!!document.querySelector('[aria-label="기록"]')`),
  );
  judge(size, 'S-06 기록', await page.eval<Measure>(MEASURE));
}

const children: ChildProcess[] = [];
const profile = mkdtempSync(join(tmpdir(), 'check-layout-'));
let failed = false;
try {
  children.push(
    spawn('npx', ['vite', 'preview', '--port', String(APP_PORT), '--strictPort'], {
      stdio: 'ignore',
    }),
    spawn(
      CHROME,
      [
        '--headless=new',
        `--remote-debugging-port=${DEBUG_PORT}`,
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      {
        stdio: 'ignore',
      },
    ),
  );
  await waitFor('vite preview', async () => (await fetch(BASE)).ok);
  const page = await Page.open();
  await page.send('Page.enable');
  // 게임 시계는 requestAnimationFrame 시각으로 흐른다. 판을 빨리 진행하려고 그 시각만 배속한다
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => { const raf = window.requestAnimationFrame.bind(window); let k = 1, t0 = performance.now(), base = t0;
      window.__checkLayoutSpeed = (nk) => { const now = performance.now(); base += (now - t0) * k; t0 = now; k = nk; };
      window.requestAnimationFrame = (cb) => raf((t) => cb(base + (t - t0) * k)); })();`,
  });
  for (const [w, h] of sizes) await checkSize(page, w, h);
  page.close();
} catch (e) {
  failed = true;
  console.error(e instanceof Error ? e.message : e);
} finally {
  // Chrome이 끝나야 프로필 폴더를 지울 수 있다
  await Promise.all(
    children.map(
      (c) =>
        new Promise((r) => {
          if (c.exitCode !== null) return r(null);
          c.once('exit', r);
          c.kill();
        }),
    ),
  );
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

for (const r of rows) {
  console.log(
    `${r.problems.length ? '✗' : '✓'} ${r.size.padEnd(10)} ${r.screen.padEnd(14)} ${r.problems.join(', ')}`,
  );
}
const bad = rows.filter((r) => r.problems.length).length;
console.log(`\n${rows.length}개 중 ${bad}개 문제`);
process.exit(failed || bad ? 1 : 0);
