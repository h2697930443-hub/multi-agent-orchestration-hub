/** agent 侧：把「飞书消息 + 上下文 + 预取文档」拼成 prompt，调模型，返回文本。 */

export function buildPrompt({ cfg, userText, userName, chatTitle, history = [], docs = [], attachmentNotes = [] }) {
  const parts = [];
  if (history.length) {
    parts.push('## 会话上下文（旧→新）');
    for (const h of history) {
      parts.push(`${h.role === 'assistant' ? '你' : h.userName || '用户'}：${truncate(h.text, 1200)}`);
    }
  }
  parts.push('## 本次要分析的消息');
  parts.push(`来自：${userName || '未知'}${chatTitle ? ` @ ${chatTitle}` : ''}`);
  parts.push(userText || '(空消息)');

  if (attachmentNotes.length) {
    parts.push('## 附件/非文本消息');
    parts.push(attachmentNotes.join('\n'));
  }
  if (docs.length) {
    parts.push('## 已自动抓取的飞书文档/多维表格原文');
    for (const d of docs) {
      parts.push(`### ${d.title}（${d.url ?? ''}）`);
      parts.push(truncate(d.text, 20000));
    }
  }
  parts.push('## 输出要求');
  parts.push('直接给结论与分析，不要复述问题，不要客套；需要引用原文时用「」标出。');
  return parts.join('\n');
}

export function truncate(s, n) {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + `\n…（已截断 ${t.length - n} 字）` : t;
}

/** OpenAI 兼容 /chat/completions；同时兼容 ollama、DeepSeek、各类中转。 */
export async function callAgent(cfg, { system, prompt, temperature = 0.3 }) {
  if (cfg.agent.mode === 'echo') {
    return `[echo 模式]\n\n${system}\n\n${prompt}`;
  }
  if (!cfg.agent.apiKey && !/localhost|127\.0\.0\.1/.test(cfg.agent.baseUrl)) {
    throw new Error('缺少 AGENT_API_KEY');
  }
  const res = await fetch(`${cfg.agent.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(cfg.agent.apiKey ? { authorization: `Bearer ${cfg.agent.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.agent.model,
      temperature,
      stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`agent HTTP ${res.status}: ${body.slice(0, 500)}`);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content ?? json?.message?.content ?? '';
  if (!text) throw new Error(`agent 返回空内容: ${JSON.stringify(json).slice(0, 300)}`);
  return text;
}

/** 飞书单条文本上限约 4k，超长自动切段。 */
export function splitForFeishu(text, size = 3500) {
  const out = [];
  let rest = String(text ?? '');
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut < size * 0.5) cut = size;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.trim()) out.push(rest);
  return out.length ? out : ['(空)'];
}
