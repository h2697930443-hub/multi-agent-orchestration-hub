// 转发型推送群（机器人把聊天室/新帖转成卡片）的解析与降噪。
// 这类消息正文形如：
//   聊天室消息
//   发言人： 趋势大哥
//   发布时间： 2026-11-10 09:28:38
//   <内容>
export function parseForward(text) {
  const s = String(text ?? '');
  const m = s.match(/发言人[:：]\s*([^\n]*?)\s*发布时间[:：]\s*([\d]{4}-[\d]{2}-[\d]{2}\s*[\d:]{8})\s*([\s\S]*)$/);
  if (m) return { kind: 'chat', who: m[1].trim(), at: m[2].trim(), body: m[3].trim() };
  const p = s.match(/圈子新帖[\s\S]*?发布时间[:：]\s*([\d]{4}-[\d]{2}-[\d]{2}\s*[\d:]{8})\s*([\s\S]*)$/);
  if (p) return { kind: 'post', who: '圈子新帖', at: p[1].trim(), body: p[2].trim() };
  return { kind: 'plain', who: '', at: '', body: s };
}

/** 交易信号关键词：命中才进纪要（对高频聊天室群用） */
export const SIGNAL_RE = /买|卖|加仓|减仓|清仓|撤退|落袋|出光|止损|止盈|涨停|跌停|回封|炸板|封板|一字|分歧|一致|仓位|低吸|埋伏|接回|弱转强|天量|换手|龙头|连板|打板|上车|先手|格局|梭哈|开板|烂板|集合竞价|开盘|尾盘/;

/** 大哥本人的发言永远保留 */
export function isLeader(parsed) {
  return /趋势大哥/.test(parsed.who || '');
}

/**
 * 降噪：noisy 群只保留「大哥发言」或「命中信号词」的消息。
 * 返回 { keep, dropped }
 */
export function denoise(rows, noisyChatIds) {
  const noisy = new Set(noisyChatIds);
  let dropped = 0;
  const keep = [];
  for (const r of rows) {
    if (!noisy.has(r.chatId)) {
      keep.push(r);
      continue;
    }
    const p = parseForward(r.text);
    if (isLeader(p) || SIGNAL_RE.test(p.body)) {
      keep.push({ ...r, _parsed: p });
    } else {
      dropped++;
    }
  }
  return { keep, dropped };
}
