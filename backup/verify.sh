#!/usr/bin/env bash
# 校验工作树与 backup/MANIFEST.tsv 是否逐文件一致
#
# 用途：冻结终检、回滚后验证、以及「怀疑有人手改了文件」时的一键体检。
# 退出码：0 = 全部一致；1 = 有差异；2 = 环境不满足
#
# 用法：
#   bash backup/verify.sh                # 校验整个工作树
#   bash backup/verify.sh src/shell.js   # 只校验指定文件

set -uo pipefail

MANIFEST="backup/MANIFEST.tsv"

if [ ! -f "$MANIFEST" ]; then
  echo "[FATAL] 找不到 $MANIFEST" >&2
  exit 2
fi
if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "[FATAL] 当前目录不是 git 仓库" >&2
  exit 2
fi

# 读清单：path \t sha \t bytes（跳过 # 注释与表头）
declare -A WANT
while IFS=$'\t' read -r p s b; do
  case "$p" in ''|'#'*|path) continue ;; esac
  WANT["$p"]="$s"
done < "$MANIFEST"

FILTER=("$@")
total=0; ok=0; missing=0; changed=0
CHANGED_LIST=""

for p in "${!WANT[@]}"; do
  # 指定了文件则只查这些
  if [ ${#FILTER[@]} -gt 0 ]; then
    hit=0
    for f in "${FILTER[@]}"; do [ "$p" = "$f" ] && hit=1; done
    [ $hit -eq 0 ] && continue
  fi

  total=$((total + 1))

  if [ ! -f "$p" ]; then
    echo "  [MISSING] $p"
    missing=$((missing + 1))
    continue
  fi

  got=$(git hash-object "$p" 2>/dev/null)
  if [ "$got" = "${WANT[$p]}" ]; then
    ok=$((ok + 1))
  else
    echo "  [CHANGED] $p"
    echo "            want ${WANT[$p]}"
    echo "            got  $got"
    changed=$((changed + 1))
    CHANGED_LIST="$CHANGED_LIST $p"
  fi
done

echo
echo "=============================================="
echo "  校验范围: ${total} 个文件"
echo "  一致    : ${ok}"
echo "  内容变更: ${changed}"
echo "  文件缺失: ${missing}"
echo "=============================================="

if [ $changed -eq 0 ] && [ $missing -eq 0 ]; then
  echo "[OK] 与 MANIFEST 逐文件一致"
  exit 0
fi

echo
echo "[注意] 出现差异不等于出错——如果这是你刚做的合法改动，"
echo "       请重新生成清单并连同改动一起提交："
echo "         node backup/gen-manifest.mjs HEAD > backup/MANIFEST.tsv"
[ -n "$CHANGED_LIST" ] && echo "       本次变更: $CHANGED_LIST"
exit 1
