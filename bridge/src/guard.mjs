// 记录器看门狗：日志 6 分钟没更新（≈ 6 轮没跑）就重启 launchd 服务。
// 用于兜住「进程还在但事件循环卡住」这种 launchd KeepAlive 检测不到的情况。
import { statSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { config } from './config.mjs';

const cfg = config({ requireFeishu: false });
const logFile = join(cfg.dataDir, 'record.log');
const stampFile = join(cfg.dataDir, 'guard.log');
const log = (m) => {
  const line = `${new Date().toISOString()} ${m}\n`;
  appendFileSync(stampFile, line);
  console.log(line.trim());
};
const STALE_MS = 6 * 60 * 1000;

if (!existsSync(logFile)) {
  log('record.log 不存在，跳过');
  process.exit(0);
}
const age = Date.now() - statSync(logFile).mtimeMs;
if (age < STALE_MS) {
  process.exit(0); // 正常，保持安静
}
log(`⚠️ 记录器 ${Math.round(age / 1000)}s 无输出，重启中`);
try {
  execSync(`launchctl kickstart -k gui/${process.getuid()}/cn.feishu.recorder`, { stdio: 'ignore' });
  log('✅ 已 kickstart cn.feishu.recorder');
} catch (e) {
  log(`❌ 重启失败: ${e.message}`);
  process.exit(1);
}
