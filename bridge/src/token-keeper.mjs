// Token 守护：每 10 分钟检查一次，快到期就主动续，续失败写告警文件。
// 独立于 record.mjs 跑（launchd），保证「到期那一刻不在拉数据」也不会断链。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.mjs';
import { api } from './token.mjs';

const cfg = config({ requireFeishu: true });
const file = join(cfg.dataDir, 'user-token.json');
const alertFile = join(cfg.dataDir, 'ALERT.txt');
const log = (...a) => console.log(new Date().toISOString(), ...a);

if (!existsSync(file)) {
  log('无 token 文件，跳过（需要 npm run auth）');
  process.exit(0);
}
const tok = JSON.parse(readFileSync(file, 'utf8'));
const left = (tok.expires_at - Date.now()) / 60000;

if (left > 10) {
  log(`access_token 还有 ${left.toFixed(0)} 分钟，无需动作`);
  process.exit(0);
}
try {
  const r = await api('', 'POST', '/open-apis/authen/v2/oauth/token', {
    body: {
      grant_type: 'refresh_token',
      client_id: cfg.appId,
      client_secret: cfg.appSecret,
      refresh_token: tok.refresh_token,
    },
  });
  writeFileSync(file, JSON.stringify({
    access_token: r.access_token,
    refresh_token: r.refresh_token,
    scope: r.scope,
    expires_at: Date.now() + (r.expires_in - 60) * 1000,
    refresh_expires_at: Date.now() + Number(r.refresh_token_expires_in ?? 604800) * 1000,
    obtained_at: Date.now(),
  }));
  log(`✅ 已续期：access_token 又活 ${r.expires_in}s，refresh 顺延 ${Math.round(Number(r.refresh_token_expires_in ?? 604800) / 86400)} 天`);
  if (existsSync(alertFile)) writeFileSync(alertFile, '');
} catch (e) {
  const msg = `❌ token 续期失败 ${new Date().toLocaleString('zh-CN')}: ${e.code ?? ''} ${e.message}\n请在 feishu-agent-bridge 跑 npm run auth 重新授权。`;
  log(msg);
  writeFileSync(alertFile, msg + '\n');
  process.exit(1);
}
