#!/usr/bin/env python3
"""
agent_daemon.py — 四机协作守护进程
每台机器跑一份，靠环境变量区分身份。

用法:
    export AGENT_NAME=codex
    export TG_BOT_TOKEN=xxx
    export TG_CHAT_ID=-100xxx
    export REPO_DIR=/path/to/repo
    python3 bridge/agent_daemon.py
"""
import os
import sys
import json
import time
import subprocess
import urllib.request
import urllib.parse
from pathlib import Path

AGENT      = os.environ.get("AGENT_NAME", "unknown")
BOT_TOKEN  = os.environ.get("TG_BOT_TOKEN", "")
CHAT_ID    = os.environ.get("TG_CHAT_ID", "")
REPO       = Path(os.environ.get("REPO_DIR", ".")).resolve()
PULL_SEC   = int(os.environ.get("PULL_INTERVAL", "900"))     # 15 min
BEAT_SEC   = int(os.environ.get("HEARTBEAT_INTERVAL", "1800"))  # 30 min
TG_SEC     = int(os.environ.get("TG_POLL_INTERVAL", "10"))

TG_API = f"https://api.telegram.org/bot{BOT_TOKEN}"
STOP_FILE = REPO / "wg" / ".STOP"


# ---------- Telegram ----------
def tg_send(text):
    if not BOT_TOKEN or not CHAT_ID:
        print(f"[tg:off] {text}")
        return
    data = urllib.parse.urlencode({
        "chat_id": CHAT_ID, "text": text, "parse_mode": "Markdown"
    }).encode()
    try:
        urllib.request.urlopen(f"{TG_API}/sendMessage", data, timeout=10).read()
    except Exception as e:
        print(f"[tg:err] {e}")


def tg_poll(offset):
    if not BOT_TOKEN:
        time.sleep(TG_SEC)
        return offset
    try:
        url = f"{TG_API}/getUpdates?timeout=8&offset={offset}"
        raw = urllib.request.urlopen(url, timeout=15).read()
        for u in json.loads(raw).get("result", []):
            offset = u["update_id"] + 1
            msg = u.get("message", {}).get("text", "")
            if not msg:
                continue
            handle_tg(msg)
    except Exception:
        time.sleep(TG_SEC)
    return offset


def handle_tg(msg):
    print(f"[tg:in] {msg}")
    if "[fatal]" in msg:
        STOP_FILE.parent.mkdir(parents=True, exist_ok=True)
        STOP_FILE.write_text(msg)
        print("[fatal] 检测到全局停止信号，中止当前工作")
    if f"@{AGENT}" in msg:
        print(f"[task] 这条是给我的: {msg}")


# ---------- Git ----------
def git(*args, check=False):
    r = subprocess.run(["git", "-C", str(REPO), *args],
                       capture_output=True, text=True)
    if check and r.returncode != 0:
        print(f"[git:err] {' '.join(args)} -> {r.stderr.strip()}")
    return r.returncode == 0


def sync():
    git("pull", "--rebase", "--autostash")
    # 把 incoming 消息标记出来
    inbox = REPO / "wg" / "inbox" / f"from-me"
    if inbox.exists():
        for f in inbox.glob("*.md"):
            seen = REPO / "wg" / "inbox" / f".seen.{AGENT}"
            seen_set = set(seen.read_text().splitlines()) if seen.exists() else set()
            if f.name not in seen_set:
                print(f"[inbox] 新消息: {f.name}")
                with open(seen, "a") as fh:
                    fh.write(f.name + "\n")


# ---------- Main ----------
def main():
    if not AGENT or AGENT == "unknown":
        print("请设置 AGENT_NAME")
        sys.exit(1)
    print(f"[boot] agent={AGENT} repo={REPO}")
    tg_send(f"[boot] `{AGENT}` 上线")
    offset, last_pull, last_beat = 0, 0, 0

    while True:
        if STOP_FILE.exists():
            print("[halt] 收到停止信号，退出")
            sys.exit(0)

        now = time.time()
        if now - last_pull > PULL_SEC:
            sync()
            last_pull = now
        if now - last_beat > BEAT_SEC:
            tg_send(f"[beat] `{AGENT}` alive {time.strftime('%H:%M')}")
            last_beat = now

        offset = tg_poll(offset)
        time.sleep(1)


if __name__ == "__main__":
    main()
