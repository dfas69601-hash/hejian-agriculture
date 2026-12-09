param(
  [string]$ServerHost = "123.249.20.89",
  [string]$SshUser = "root",
  [string]$KeyPath = "$HOME\.ssh\hejian-flexus-deploy"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Archive = Join-Path $Root "outputs\cloud\flexus-demo-site-20261209.tgz"
$BackendArchive = Join-Path $Root "outputs\cloud\flexus-backend-src-20261209-v2.tgz"

if (-not (Test-Path $Archive)) { throw "未找到前端部署包: $Archive" }
if (-not (Test-Path $BackendArchive)) { throw "未找到后端源码包: $BackendArchive" }

Write-Host "==> [1/3] 上传最新前端包和后端源码包到 $SshUser@$ServerHost:/tmp ..."
scp -i $KeyPath $Archive $BackendArchive "${SshUser}@${ServerHost}:/tmp/"

Write-Host "==> [2/3] 更新 /srv/hejian，同步 /api/farming/* 并重启后端容器 ..."
$RemoteCmd = @'
set -euo pipefail
SRV_DIR=/srv/hejian
if [ ! -d "$SRV_DIR" ]; then
  echo "未找到宿主 Caddy 站点目录: $SRV_DIR" >&2
  exit 1
fi

ts=$(date +%Y%m%d-%H%M%S)
mkdir -p "/tmp/hejian-backup-$ts"
cp -a "$SRV_DIR/." "/tmp/hejian-backup-$ts/" 2>/dev/null || true

tar -xzf /tmp/flexus-demo-site-20261209.tgz -C "$SRV_DIR"

BCID=$(docker ps --format '{{.ID}} {{.Image}} {{.Names}}' | awk '/backend|infront/ {print $1; exit}')
if [ -z "$BCID" ]; then
  echo "未找到运行中的后端容器" >&2
  exit 1
fi
echo "    同步新增 /api/farming/* 模块至后端容器: $BCID"
mkdir -p /tmp/hejian-backend-up
tar -xzf /tmp/flexus-backend-src-20261209-v2.tgz -C /tmp/hejian-backend-up
docker cp /tmp/hejian-backend-up/src/. "$BCID:/app/src/"
docker restart "$BCID"
rm -rf /tmp/hejian-backend-up

rm -f /tmp/flexus-demo-site-20261209.tgz /tmp/flexus-backend-src-20261209-v2.tgz
echo "    云端全栈部署完成（旧版已备份至 /tmp/hejian-backup-$ts）"
'@

$RemoteCmd -replace "`r`n", "`n" | ssh -i $KeyPath "${SshUser}@${ServerHost}" "bash -s"

Write-Host "==> [3/3] 公网 HTTPS 验证 ..."
curl.exe -skI -H "Accept-Encoding: gzip" "https://$ServerHost/" | Select-Object -First 10
curl.exe -skI -H "Accept-Encoding: gzip" "https://$ServerHost/demo/production.html" | Select-Object -First 10
curl.exe -skI -H "Accept-Encoding: gzip" "https://$ServerHost/demo/supply.html" | Select-Object -First 10
curl.exe -sk "https://$ServerHost/api/health" | Select-Object -First 5
Write-Host "全部上线完成！"
