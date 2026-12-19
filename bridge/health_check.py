#!/usr/bin/env python3
"""飞书链路自检：进程、轮询时效、今日条数、token 剩余、近期报错。异常时推微信。"""
import json, subprocess, time, os, datetime, re, sys

BASE = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(BASE, "data/record.log")
ARCH = os.path.join(BASE, "data/archive")
TOKEN = os.path.join(BASE, "data/user-token.json")
CHATS = {"oc_REDACTED_CHAT_ID": "主群", "oc_REDACTED_CHAT_ID": "群B"}

def procs():
    out = subprocess.run(["pgrep", "-fl", "record.mjs|signals.mjs"], capture_output=True, text=True).stdout
    return "record.mjs" in out, "signals.mjs" in out

def last_poll():
    try:
        lines = open(LOG, errors="ignore").read().strip().split("\n")[-40:]
    except FileNotFoundError:
        return None
    ts = []
    for l in lines:
        m = re.match(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})", l)
        if m: ts.append(m.group(1))
    if not ts: return None
    return datetime.datetime.strptime(ts[-1], "%Y-%m-%dT%H:%M:%S")

def today_counts():
    day = datetime.datetime.now().strftime("%Y-%m-%d")
    res = {}
    for cid, name in CHATS.items():
        p = os.path.join(ARCH, cid, f"{day}.jsonl")
        try: res[name] = sum(1 for _ in open(p))
        except FileNotFoundError: res[name] = 0
    return res

def token_left():
    try:
        d = json.load(open(TOKEN))
        now = time.time() * 1000
        acc = (float(d["expires_at"]) - now) / 3.6e6
        ref = (float(d["refresh_expires_at"]) - now) / 8.64e7
        return acc, ref
    except Exception:
        return None, None

def main():
    rec, sig = procs()
    lp = last_poll()
    age = (datetime.datetime.now(datetime.UTC).replace(tzinfo=None) - lp).total_seconds() if lp else 9e9
    counts = today_counts()
    acc, ref = token_left()
    recent_err = "99991677" in open(LOG, errors="ignore").read()[-3000:]
    problems = []
    if not rec: problems.append("采集进程挂了")
    if not sig: problems.append("信号进程挂了")
    if age > 180: problems.append(f"轮询已停 {int(age/60)} 分钟")
    if recent_err: problems.append("token 过期报错")
    if ref is not None and ref < 2: problems.append(f"refresh token 只剩 {ref:.1f} 天")

    head = "✅ 链路正常" if not problems else "⚠️ 链路异常"
    lines = [f"{head}  {datetime.datetime.now():%m-%d %H:%M}",
             f"轮询: {int(age)}秒前 | 今日 主群{counts['主群']}条 群B{counts['群B']}条",
             f"token: 访问{(f'{acc:.1f}小时' if acc is not None else '?')} / 刷新{(f'{ref:.1f}天' if ref is not None else '?')}"]
    if problems:
        lines.append("问题: " + "；".join(problems))
        lines.append("修复: cd ~/Documents/deepseek-harness/default-workspace/feishu-agent-bridge && npm run auth")
    msg = "\n".join(lines)
    print(msg)
    if problems:
        subprocess.run(["node", "src/notify.mjs", "飞书链路异常", msg], cwd=BASE, capture_output=True)

if __name__ == "__main__":
    main()
