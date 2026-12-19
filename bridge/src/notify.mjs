// 多通道推送：企业微信群机器人 / Server酱(微信服务号) / 微信Mac客户端 / macOS 通知
// 配置写在 .env：WECOM_WEBHOOK、SERVERCHAN_KEY、WECHAT_MAC_SESSION
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const envFile = path.join(ROOT, '..', '.env');
const env = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const WECOM = env.WECOM_WEBHOOK || '';
const FEISHU = env.FEISHU_WEBHOOK || '';
const ENABLED = (env.NOTIFY_CHANNELS || 'feishu,macos').split(',').map((x) => x.trim()).filter(Boolean);
const SCT = env.SERVERCHAN_KEY || '';
const MAC_SESSION = env.WECHAT_MAC_SESSION || '';   // 例：文件传输助手
const MAC_ON = env.WECHAT_MAC_PUSH === '1';

async function pushFeishu(title, body) {
  if (!FEISHU) return false;
  const r = await fetch(FEISHU, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ msg_type: 'text', content: { text: `${title}\n${body}` } }),
  });
  const j = await r.json().catch(() => ({}));
  return j.code === 0 || j.StatusCode === 0;
}

async function pushWecom(title, body) {
  if (!WECOM) return false;
  const r = await fetch(WECOM, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ msgtype: 'text', text: { content: `${title}\n${body}` } }),
  });
  const j = await r.json().catch(() => ({}));
  return j.errcode === 0;
}

async function pushServerChan(title, body) {
  if (!SCT) return false;
  const url = `https://sctapi.ftqq.com/${SCT}.send`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title, desp: body }),
  });
  const j = await r.json().catch(() => ({}));
  return j.code === 0;
}

function pushMacOS(title, body, sound = true) {
  const script = `display notification ${JSON.stringify(body)} with title ${JSON.stringify(title)}${sound ? ' sound name "Glass"' : ''}`;
  execFile('osascript', ['-e', script], () => {});
  return true;
}

// 通过本机微信客户端发到指定会话（需辅助功能权限，且该会话已打开）
function pushWechatMac(text) {
  if (!MAC_ON || !MAC_SESSION) return false;
  const script = `
  tell application "WeChat" to activate
  delay 0.4
  set the clipboard to ${JSON.stringify(text)}
  tell application "System Events" to keystroke "v" using command down
  delay 0.3
  tell application "System Events" to key code 36
  `;
  execFile('osascript', ['-e', script], (e) => e && console.error('wechat-mac 失败', e.message));
  return true;
}

export default async function notify(title, body, { sound = true, channels = null } = {}) {
  const text = String(body || '').slice(0, 400);
  const on = (c) => ENABLED.includes(c) && (!channels || channels.includes(c));
  let sent = [];
  if (on('feishu') && await pushFeishu(title, text).catch(() => false)) sent.push('feishu');
  if (on('wecom') && await pushWecom(title, text).catch(() => false)) sent.push('wecom');
  if (on('serverchan') && await pushServerChan(title, text).catch(() => false)) sent.push('serverchan');
  if (on('wechat-mac') && pushWechatMac(`${title}\n${text}`)) sent.push('wechat-mac');
  if (on('macos')) { pushMacOS(title, text, sound); sent.push('macos'); }
  return sent;
}

// 命令行：node src/notify.mjs "标题" "内容"
if (process.argv[1] && process.argv[1].endsWith('notify.mjs')) {
  const [t = '提醒', b = ''] = process.argv.slice(2);
  notify(t, b).then((s) => console.log('已推送通道:', s.join(', ')));
}
