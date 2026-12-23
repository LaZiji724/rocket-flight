#!/bin/bash
# macOS 双击启动；不安装依赖、不构建、不修改系统设置。
set -e
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  printf '未找到 Python 3。请在 VS Code 中使用 Live Server，或安装 Python 3 后重试。\n'
  read -r -p '按回车退出…' unused_input
  exit 1
fi
printf '苍穹 · 轨道飞行计划\n正在启动本地服务器，关闭此窗口或按 Ctrl+C 即可停止。\n'
python3 - <<'PY'
import functools
import http.server
import threading
import webbrowser

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory='.')
server = None
for port in range(8765, 8786):
    try:
        server = http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)
        break
    except OSError:
        continue
if server is None:
    raise SystemExit('8765–8785 端口均不可用，请使用任意静态服务器启动本目录。')
url = f'http://127.0.0.1:{server.server_port}/'
print(f'本地地址：{url}', flush=True)
threading.Timer(0.5, lambda: webbrowser.open(url)).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    print('\n飞行服务器已关闭。')
finally:
    server.server_close()
PY
