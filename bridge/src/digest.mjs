// 总结器：读归档 → 出 markdown 纪要（概览/时间线/待办/链接/高频词）
//   npm run digest                     今天
//   npm run digest -- --date 2026-11-09
//   npm run digest -- --hours 6        最近 6 小时
//   npm run digest -- --chat oc_xxx
//   npm run digest -- --push           生成后推回飞书 PUSH_DIGEST_CHAT
// AGENT_MODE=template 时不调模型（纯统计+抽取也能用）；openai 时加一段模型洞见。
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.mjs';
import { Archive, dayKey } from './archive.mjs';
import { Store } from './store.mjs';
import { makeClient, sendText } from './feishu.mjs';
import { callAgent, splitForFeishu, truncate } from './agent.mjs';
import { parseForward, denoise } from './filters.mjs';

const argv = process.argv.slice(2);
const arg = (k, d = '') => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? (argv[i + 1] ?? d) : d;
};
const flag = (k) => argv.includes(`--${k}`);

const cfg = config({ requireFeishu: false });
const archive = new Archive(cfg.dataDir);
const store = new Store(cfg.dataDir);
const names = archive.chatNames();

/* ── 取数 ─────────────────────────────────────────────────────────────── */
const hours = Number(arg('hours', '0')) || 0;
const daysSpan = Number(arg('days', '0')) || 0;
const day = arg('date', '') || dayKey(Date.now());
const onlyChat = arg('chat', '');
// 默认只总结 WATCH_CHATS 里配置的会话（与记录范围一致），--all 才汇总归档里全部
const chats = onlyChat ? [onlyChat] : (flag('all') ? null : (cfg.watchChats.length ? cfg.watchChats : null));

let rows = archive.readDayAll(day, chats);
if (daysSpan > 1) {
  const ids = chats ?? archive.chats();
  const all = new Set();
  for (let i = 0; i < daysSpan; i++) all.add(dayKey(Date.now() - i * 86400e3));
  rows = ids
    .flatMap((c) => [...all].flatMap((d) => archive.readDay(c, d)))
    .sort((a, b) => a.ts - b.ts);
}
if (hours) {
  const from = Date.now() - hours * 3600 * 1000;
  const ids = chats ?? archive.chats();
  const span = Math.min(7, Math.ceil(hours / 24) + 1);
  const days = [];
  for (let i = 0; i < span; i++) days.push(dayKey(from - i * 0 + i * 86400e3));
  const all = [...new Set([...days, day])];
  rows = ids
    .flatMap((c) => all.flatMap((d) => archive.readDay(c, d)))
    .filter((r) => r.ts >= from)
    .sort((a, b) => a.ts - b.ts);
}

if (!rows.length) {
  console.log(`[${day}] 没有归档记录。先跑 npm run record（或 npm run chats 看会话）。`);
  process.exit(0);
}

// --only-if-new：给定时任务用。没有新消息就跳过，不覆盖上次的纪要。
const scopeKey = `digest:${arg('date', '') || (daysSpan > 1 ? `d${daysSpan}` : hours ? `h${hours}` : day)}:${onlyChat || 'all'}`;
if (flag('only-if-new')) {
  const newest = Math.max(...rows.map((r) => r.ts));
  const last = Number(store.cursor(scopeKey) ?? 0);
  if (last && newest <= last) {
    console.log(`[${scopeKey}] 没有新消息（最近一条 ${new Date(newest).toLocaleString('zh-CN')} ≤ 上次 ${new Date(last).toLocaleString('zh-CN')}），跳过。`);
    process.exit(0);
  }
}

/* ── 降噪：NOISY_CHATS 里的群只留大哥发言 + 信号句 ─────────────────── */
const noisyChats = (process.env.NOISY_CHATS || '').split(',').map((x) => x.trim()).filter(Boolean);
const rawCount = rows.length;
const speakerOf = (r) => {
  const p = r._parsed ?? parseForward(r.text);
  return p.who || r.senderName || r.senderId || '未知';
};
let droppedNoise = 0;
if (noisyChats.length) {
  const d = denoise(rows, noisyChats);
  rows = d.keep;
  droppedNoise = d.dropped;
}

// 同一条内容常同时推送到「聊天室」和「新帖群」，按 内容+分钟 去重
{
  const seen = new Set();
  const uniq = [];
  let dup = 0;
  for (const r of rows) {
    const p = r._parsed ?? parseForward(r.text);
    // 只对转发型（聊天室/新帖）去重，避免误合并用户真实重复发言
    const key = p.kind === 'plain' ? `plain:${r.messageId}` : String(p.body).replace(/\s+/g, '').slice(0, 80);
    if (seen.has(key)) { dup++; continue; }
    seen.add(key);
    uniq.push(r);
  }
  rows = uniq;
  droppedNoise += dup;
}

/* ── 统计 ─────────────────────────────────────────────────────────────── */
const hhmm = (ts) => new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const perChat = new Map();
const perUser = new Map();
const linkCount = new Map();
const hourHist = new Map();
for (const r of rows) {
  perChat.set(r.chatId, (perChat.get(r.chatId) ?? 0) + 1);
  const who = speakerOf(r);
  perUser.set(who, (perUser.get(who) ?? 0) + 1);
  for (const l of r.links ?? []) linkCount.set(l, (linkCount.get(l) ?? 0) + 1);
  const h = new Date(r.ts).getHours();
  hourHist.set(h, (hourHist.get(h) ?? 0) + 1);
}
const nameOfChat = (id) => names[id] || id;

// 高频词：中文 2-4 字片段 + 英文单词，去停用词
const STOP = new Set('我们 你们 他们 这个 那个 什么 就是 可以 然后 现在 今天 明天 昨天 一下 需要 已经 因为 所以 但是 如果 还是 不是 没有 一个 各位 大家 收到 好的 谢谢 辛苦 麻烦 这个 那个 问题 时间 情况'.split(' '));
const freq = new Map();
for (const r of rows) {
  const t = String(r.text ?? '').replace(/https?:\/\/\S+/g, ' ');
  for (const w of t.match(/[\u4e00-\u9fa5]{2,4}|[A-Za-z][A-Za-z0-9_.#-]{2,}/g) ?? []) {
    if (STOP.has(w)) continue;
    if (/^(https?|www|com|cn|feishu|larksuite)$/i.test(w)) continue;
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }
}
const topWords = [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 20);

// 待办候选句
const TODO_RE = /(请|麻烦|需要|要|务必|记得)(.{0,40}?)(一下|发|给|确认|跟进|落地|同步|回复|安排|评估|对齐|提供)|(截止|deadline|DDL|之前|前完成|本周[一二三四五六日天]|周[一二三四五六日天]前|今天内|明天)/i;
const todos = rows
  .filter((r) => TODO_RE.test(String(r.text ?? '')))
  .slice(0, 60)
  .map((r) => {
    const p = r._parsed ?? parseForward(r.text);
    return `- ${p.at ? p.at.slice(11, 16) : hhmm(r.ts)} [${nameOfChat(r.chatId)}] ${speakerOf(r)}：${truncate(String(p.body).replace(/\n/g, ' '), 160)}`;
  });

/* ── 正文 ─────────────────────────────────────────────────────────────── */
const overview = [
  '| 会话 | 消息数 | 参与人 |',
  '|---|---|---|',
  ...[...perChat.entries()].sort((a, b) => b[1] - a[1]).map(([id, n]) => {
    const people = new Set(rows.filter((r) => r.chatId === id).map((r) => speakerOf(r)));
    return `| ${nameOfChat(id)} | ${n} | ${people.size} |`;
  }),
].join('\n');

const multi = perChat.size > 1;
const timeline = rows.slice(0, 800).map((r) => {
  const p = r._parsed ?? parseForward(r.text);
  const who = p.who || r.senderName || r.senderId || '?';
  const at = p.at ? p.at.slice(11, 16) : hhmm(r.ts);
  const body = truncate(String(p.body ?? '').replace(/\n+/g, ' / '), 300);
  return `- \`${at}\`${multi ? ` [${nameOfChat(r.chatId)}]` : ''} **${who}**：${body}`;
});

let insight = '';
// 优先用人工/agent 写好的洞见文件：data/insights/<day>.md
const insightFile = join(cfg.dataDir, 'insights', `${day}.md`);
if (existsSync(insightFile)) {
  insight = readFileSync(insightFile, 'utf8').trim();
} else if (cfg.agent.mode !== 'template') {
  const transcript = rows
    .slice(0, 1500)
    .map((r) => `[${new Date(r.ts).toLocaleString('zh-CN')}] (${nameOfChat(r.chatId)}) ${r.senderName || r.senderId}: ${r.text}`)
    .join('\n');
  const prompt = [
    `以下是 ${day} 的飞书团队沟通记录（共 ${rows.length} 条，${perChat.size} 个会话）。`,
    '请输出 markdown 纪要，结构固定：',
    '## 今日要点（3-7 条，按重要性排序，每条附一句依据）',
    '## 决策与结论（谁定了什么）',
    '## 待办（负责人 / 事项 / 期限，用表格；没写负责人就标「未指定」）',
    '## 风险与阻塞',
    '## 没解决/悬而未决的问题',
    '只写记录里真的出现过的信息，不要推测补充。',
    '',
    '## 原始记录',
    truncate(transcript, 60000),
  ].join('\n');
  try {
    insight = await callAgent(cfg, { system: cfg.systemPrompt, prompt });
  } catch (e) {
    insight = `> ⚠️ 模型总结失败（${e.message}），下面只有结构化部分。`;
  }
} else {
  insight = '> 当前 AGENT_MODE=template：只做结构化归档。设 AGENT_MODE=openai + AGENT_API_KEY 可加模型洞见。';
}

const md = [
  `# 飞书记录纪要 · ${daysSpan > 1 ? `最近 ${daysSpan} 天（至 ${day}）` : hours ? `最近 ${hours} 小时` : day}`,
  '',
  `> 生成于 ${new Date().toLocaleString('zh-CN')} ｜ 覆盖 ${perChat.size} 个会话 ｜ ${rows.length} 条入稿消息 ｜ 发言 ${perUser.size} 人`
    + (droppedNoise ? ` ｜ 已滤除 ${droppedNoise} 条无信号噪音（原始 ${rawCount} 条）` : ''),
  '',
  '## 一、概览',
  '',
  overview,
  '',
  '## 二、模型纪要',
  '',
  insight,
  '',
  '## 三、待办候选（规则抽取，需人工确认）',
  '',
  todos.length ? todos.join('\n') : '- 无',
  '',
  '## 四、链接与文档',
  '',
  linkCount.size
    ? [...linkCount.entries()].sort((a, b) => b[1] - a[1]).map(([u, n]) => `- ${u}${n > 1 ? ` （出现 ${n} 次）` : ''}`).join('\n')
    : '- 无',
  '',
  '## 五、高频词',
  '',
  topWords.length ? topWords.map(([w, n]) => `\`${w}\`×${n}`).join('、') : '- 无',
  '',
  `## 六、活跃时段`,
  '',
  [...hourHist.entries()].sort((a, b) => a[0] - b[0]).map(([h, n]) => `\`${String(h).padStart(2, '0')}:00\` ${'█'.repeat(Math.min(n, 40))} ${n}`).join('\n'),
  '',
  `## 附：时间线${rows.length > 800 ? '（仅前 800 条）' : ''}`,
  timeline.join('\n'),
  '',
].join('\n');

/* ── 落盘 ─────────────────────────────────────────────────────────────── */
const outDir = cfg.digestDir || join(cfg.dataDir, 'digests');
mkdirSync(outDir, { recursive: true });
const suffix = `${daysSpan > 1 ? `-${daysSpan}d` : hours ? `-${hours}h` : ''}${onlyChat ? `-${onlyChat}` : ''}`;
const outFile = arg('out', join(outDir, `${day}${suffix}.md`));
writeFileSync(outFile, md);
store.setCursor(scopeKey, Math.max(...rows.map((r) => r.ts)));
console.log(`✅ 纪要已生成：${outFile}（${md.length} 字，${rows.length} 条消息）`);

if (flag('push') && cfg.pushDigestChat) {
  const client = makeClient(cfg);
  for (const chunk of splitForFeishu(md.slice(0, 12000))) await sendText(client, { chatId: cfg.pushDigestChat, text: chunk });
  console.log(`📤 已推送到 ${cfg.pushDigestChat}`);
}
