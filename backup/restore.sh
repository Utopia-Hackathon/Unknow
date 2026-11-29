#!/usr/bin/env bash
# 从快照包恢复工作树，并自动校验
#
# 设计原则：恢复完必须能自证「字节一致」。所以本脚本最后一步永远调 backup/verify.sh，
# 校验失败就以非 0 退出——不允许出现「恢复了但不知道对不对」的状态。
#
# 用法：
#   bash backup/restore.sh --list                       # 列出可用快照
#   bash backup/restore.sh zxhc-6de8a0f5.tar.gz         # 从本地快照恢复（解到 ./_restore/）
#   bash backup/restore.sh --from-release --ref main    # 从 GitHub tarball 恢复
#   bash backup/restore.sh --file data/stores.json <blob-sha>   # 单文件恢复
#
# 安全约定：
#   - 默认不覆盖当前工作树，解到 ./_restore/ 供人工比对后再决定是否替换
#   - 加 --in-place 才会覆盖；覆盖前自动把原文件备份到 ./_restore-backup-<时间戳>/
#   - 任何情况下都不动 .git/

set -uo pipefail

REPO="${REPO:-Utopia-Hackathon/Unknow}"
STAMP=$(date +%Y%m%d-%H%M%S)
IN_PLACE=0
SRC=""
MODE="snapshot"
FILE_PATH=""
BLOB_SHA=""
REF="main"

die() { echo "[FATAL] $*" >&2; exit 2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --in-place) IN_PLACE=1; shift ;;
    --list) ls -1t backup/*.tar.gz backup/*.bundle 2>/dev/null || echo "（backup/ 下没有快照包）"; exit 0 ;;
    --from-release) MODE="remote"; shift ;;
    --ref) REF="$2"; shift 2 ;;
    --file) MODE="single"; FILE_PATH="$2"; BLOB_SHA="${3:-}"; shift 2; [ $# -gt 0 ] && [ "${1:0:2}" != "--" ] && { BLOB_SHA="$1"; shift; } ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    -*) die "未知参数 $1" ;;
    *) SRC="$1"; shift ;;
  esac
done

require_git() { git rev-parse --git-dir >/dev/null 2>&1 || die "当前目录不是 git 仓库"; }

# ---------- 单文件恢复（REST blob） ----------
if [ "$MODE" = "single" ]; then
  require_git
  [ -n "$FILE_PATH" ] || die "缺少文件路径。示例：--file data/stores.json <blob-sha>"
  [ -n "$BLOB_SHA" ] || die "缺少 blob sha。可从 backup/MANIFEST.tsv 第 2 列查"

  echo "== 单文件恢复：$FILE_PATH  <-  blob $BLOB_SHA"

  if [ $IN_PLACE -eq 1 ] && [ -f "$FILE_PATH" ]; then
    mkdir -p "_restore-backup-$STAMP"
    cp -a "$FILE_PATH" "_restore-backup-$STAMP/"
    echo "   原文件已备份到 _restore-backup-$STAMP/"
  fi

  mkdir -p "$(dirname "$FILE_PATH")"
  # 优先本地对象，没有再走 REST
  if git cat-file -t "$BLOB_SHA" >/dev/null 2>&1; then
    git cat-file blob "$BLOB_SHA" > "$FILE_PATH"
    echo "   来源：本地 git 对象"
  else
    command -v gh >/dev/null 2>&1 || die "本地无该对象，且未安装 gh，无法走 REST"
    gh api "repos/$REPO/git/blobs/$BLOB_SHA" --jq .content | tr -d '\n' | base64 -d > "$FILE_PATH"
    echo "   来源：GitHub REST"
  fi

  GOT=$(git hash-object "$FILE_PATH")
  echo "   校验：$GOT"
  [ "$GOT" = "$BLOB_SHA" ] || die "校验失败：期望 $BLOB_SHA，实得 $GOT"
  echo "[OK] 单文件恢复成功，字节一致（$(wc -c < "$FILE_PATH") 字节）"
  exit 0
fi

# ---------- 全量快照恢复 ----------
TMP=""
if [ "$MODE" = "remote" ]; then
  command -v gh >/dev/null 2>&1 || die "需要 gh（已授权）才能拉远程快照"
  TMP="zxhc-remote-$STAMP.tar.gz"
  echo "== 拉取远程快照 ref=$REF ..."
  gh api "repos/$REPO/tarball/$REF" > "$TMP" || die "下载失败"
  SRC="$TMP"
else
  [ -n "$SRC" ] || die "缺少快照包。用 --list 查看，或 --from-release --ref main"
  [ -f "$SRC" ] || die "快照包不存在：$SRC"
fi

DEST="./_restore/$STAMP"
mkdir -p "$DEST"
echo "== 解包 $SRC -> $DEST"
tar -xzf "$SRC" -C "$DEST" || die "解包失败（是 .tar.gz 吗？bundle 请用 git clone）"

TOP=$(ls -1 "$DEST" | head -1)
[ -n "$TOP" ] || die "解包后为空"
SRC_ROOT="$DEST/$TOP"

NFILES=$(find "$SRC_ROOT" -type f | wc -l | tr -d ' ')
echo "   文件数：$NFILES"

# 与清单比对（在解包目录内跑，不受当前工作树干扰）
MANIFEST_ABS="$(cd "$(dirname "$0")" && pwd)/MANIFEST.tsv"
if [ -f "$MANIFEST_ABS" ]; then
  cd "$SRC_ROOT" || die "无法进入 $SRC_ROOT"
  BAD=0; CHECKED=0
  while IFS=$'\t' read -r p s b; do
    case "$p" in ''|'#'*|path) continue ;; esac
    CHECKED=$((CHECKED+1))
    if [ ! -f "$p" ]; then echo "  [MISSING] $p"; BAD=$((BAD+1)); continue; fi
    got=$(git hash-object "$p" 2>/dev/null)
    [ "$got" = "$s" ] || { echo "  [CHANGED] $p"; BAD=$((BAD+1)); }
  done < "$MANIFEST_ABS"
  cd - >/dev/null
  echo "   清单比对：$CHECKED 项，不一致 $BAD 项"
  [ $BAD -ne 0 ] && die "快照与 MANIFEST 不符（快照可能与清单不同版本），已解到 $SRC_ROOT 供人工检查"
else
  echo "   [WARN] 未找到 $MANIFEST_ABS，跳过逐文件校验"
fi

if [ $IN_PLACE -eq 1 ]; then
  require_git
  mkdir -p "_restore-backup-$STAMP"
  echo "== 覆盖工作树（原件备份到 _restore-backup-$STAMP/）"
  rsync -a --exclude='.git' --backup --backup-dir="_restore-backup-$STAMP" "$SRC_ROOT"/ ./ \
    || die "覆盖失败（需要 rsync）"
  echo "== 覆盖后校验"
  bash backup/verify.sh || die "覆盖后校验未通过"
else
  echo
  echo "[OK] 已解到 $SRC_ROOT（未改动当前工作树）"
  echo "     人工比对后再决定是否覆盖："
  echo "       bash backup/restore.sh $SRC --in-place"
fi

[ -n "$TMP" ] && rm -f "$TMP"
