#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node.js 22.13 或更高版本（推荐 Node.js 24 LTS）。"
  echo "下载地址：https://nodejs.org/"
  exit 1
fi

node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<13)){console.error('需要 Node.js 22.13 或更高版本，当前版本：'+process.versions.node);process.exit(1)}"

echo "正在启动墨卷图书馆管理系统…"
echo "启动后请在浏览器打开：http://localhost:${PORT:-3000}"
echo "按 Ctrl+C 可安全停止服务。"
exec node server.mjs
