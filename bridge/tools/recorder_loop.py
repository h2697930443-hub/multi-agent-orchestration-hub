#!/usr/bin/env python3
"""常驻版抓取器：内部循环调用 record.mjs --once，替代 launchd 的 StartInterval=60。
原因：macOS 休眠/唤醒后 StartInterval 会漏触发（12-08/12-09/12-11 各停摆 30-40 分钟）。
"""
import subprocess, sys, time, os, datetime

BASE = "/workspace/feishu-agent-bridge"
NODE = "/opt/homebrew/bin/node"
SCRIPT = os.path.join(BASE, "src", "record.mjs")
INTERVAL = 60

def log(msg):
    print(f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {msg}", flush=True)

log("recorder_loop 启动")
while True:
    t0 = time.time()
    try:
        pr = subprocess.Popen([NODE, SCRIPT, "--as", "user", "--once"],
                              cwd=BASE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            out, err = pr.communicate(timeout=120)
        except subprocess.TimeoutExpired:
            pr.kill()                      # 硬杀，避免卡在网络调用里
            try: pr.communicate(timeout=10)
            except Exception: pass
            log("子进程超时已强杀")
            time.sleep(5); continue
        if out:
            with open(os.path.join(BASE, "data", "record.log"), "a") as f:
                f.write(out)
        if pr.returncode != 0:
            log(f"失败 rc={pr.returncode} {(err or '')[-200:]}")
        else:
            log("ok")
    except subprocess.TimeoutExpired:
        log("超时（>180s），下一轮重试")
    except Exception as e:
        log(f"异常 {type(e).__name__}: {e}")
    time.sleep(max(5, INTERVAL - (time.time() - t0)))
