// 增量信号机：每 10 秒读归档，只把「大哥的可执行指令」挑出来，落盘 + 弹通知
// 用法：node src/signals.mjs           常驻
//      node src/signals.mjs --replay 今天  回放当天，不弹通知
import fs from 'node:fs';
import path from 'node:path';
import notify from './notify.mjs';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const DATA = path.join(ROOT, '..', 'data');
const ARCH = path.join(DATA, 'archive');
const SIGDIR = path.join(DATA, 'signals');
const STATE = path.join(SIGDIR, 'state.json');
const CHATS = ['oc_REDACTED_CHAT_ID', 'oc_REDACTED_CHAT_ID'];
const WHO = /(趋势大哥|飞飞)/;
const replay = process.argv.includes('--replay');

const STRONG = /(一把出光|出光|清仓|全清|空仓|撤退|走人|止损|跌破)/;
const MED = /(落袋|减半|减仓|加仓|买入|买一点|打板|捞|埋伏|冲高|卡异动|弱转强|见好就收|干)/;

fs.mkdirSync(SIGDIR, { recursive: true });
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { seen: [] };
const seen = new Set(state.seen);

function today() {
  const d = new Date(Date.now() + 8 * 3600e3);
  return d.toISOString().slice(0, 10);
}
async function notifyAll(title, body, strong) {
  if (replay) return;
  // 强信号：全通道（含微信）；普通指令：只弹本机通知，省微信额度
  const channels = strong ? null : ['macos'];
  try { await notify(title, body, { channels }); } catch (e) { console.error('notify 失败', e.message); }
}
function pick() {
  const day = today();
  const out = [];
  for (const chat of CHATS) {
    const f = path.join(ARCH, chat, `${day}.jsonl`);
    if (!fs.existsSync(f)) continue;
    const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
    for (const l of lines) {
      let r; try { r = JSON.parse(l); } catch { continue; }
      const raw = String(r.text || '');
      const who = (raw.match(/发言人：\s*(.+?)发布时间：/) || [])[1] || '';
      if (!WHO.test(who)) continue;
      if (seen.has(r.messageId)) continue;
      const when = (raw.match(/发布时间：\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/) || [])[1] || '';
      const text = raw.replace(/^[\s\S]*?发布时间：\s*\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/, '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const strong = STRONG.test(text), med = MED.test(text);
      if (!strong && !med) continue;
      const prices = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(元|块|个点|%)/g)].map((m) => m[1] + m[2]);
      out.push({ messageId: r.messageId, chat, who, when, text, strong, prices });
    }
  }
  return out;
}

if (replay) {
  const found = pick();
  console.log(`回放：命中 ${found.length} 条可执行指令\n`);
  for (const s of found.slice(-15)) {
    console.log(`[${s.strong ? '强' : '中'}] ${s.text.slice(0, 110)}${s.prices.length ? '  ⟵ ' + s.prices.join('/') : ''}`);
  }
  process.exit(0);
}

async function round() {
  const found = pick();
  if (!found.length) return;
  const day = today();
  const f = path.join(SIGDIR, `${day}.jsonl`);
  for (const s of found) {
    fs.appendFileSync(f, JSON.stringify({ ...s, at: new Date().toISOString() }) + '\n');
    seen.add(s.messageId);
    await notifyAll(s.strong ? '大哥·强信号' : '大哥·指令', `${s.when} ${s.text.slice(0, 120)}`, s.strong);
  }
  fs.writeFileSync(STATE, JSON.stringify({ seen: [...seen].slice(-3000) }));
  console.log(new Date().toISOString(), '新增信号', found.length);
}
round().catch((e) => console.error(e));
setInterval(() => round().catch((e) => console.error(e)), 10_000);
