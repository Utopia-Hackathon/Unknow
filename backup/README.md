# backup/ —— 备份清单与恢复工具

> 这个目录**不存快照包本体**，只存「怎么确认备份完整、怎么恢复、恢复过没有」这三件事。
> 快照包放在仓库外（见 §三）。理由见 §一，这里先说清楚，避免以后有人往里塞 tar。

## 一、为什么不在仓库里放快照包

直觉上「仓库里建个 backup/ 放 zip」很自然，但会造成三个实际问题：

| 问题 | 后果 |
| --- | --- |
| **自我膨胀** | 仓库现在 358 个文件、40.8 MiB。塞一份快照进去，下次备份把这份快照也打进新快照，再下次连两份一起打——体积按指数滚，几十 MB 很快变成几百 MB |
| **同生共死** | 备份和原件在同一个 git 仓库。仓库损坏、误 force push、组织被回收时，**备份跟着一起没**，等于没有备份 |
| **克隆变慢** | 每个新成员 `git clone` 都要拉全部历史，含 40 MiB 素材已经不快，再加备份历史会明显拖慢 |

所以这里的分工是：

- **仓库内（本目录）**：清单、脚本、演练记录 —— 纯文本，几 KB，可版本化，随代码一起演进
- **仓库外**：快照包本体（`.tar.gz` / `.bundle`）—— 二进制、大、与代码不同生命周期

## 二、仓库内有什么

| 文件 | 作用 | 谁用 |
| --- | --- | --- |
| `MANIFEST.tsv` | 全仓库 358 个文件的 `path / blob_sha / bytes` 清单 | 冻结终检、回滚后校验 |
| `gen-manifest.mjs` | 重新生成清单：`node backup/gen-manifest.mjs HEAD > backup/MANIFEST.tsv` | 每次合入影响文件的改动后 |
| `verify.sh` | 逐文件比对工作树与清单，退出码 0/1/2 | 冻结终检、怀疑被手改时 |
| `restore.sh` | 从快照包 / GitHub tarball / 单个 blob 恢复，**恢复后自动校验** | 真出事时 |
| `README.md` | 本文件 | — |
| `DRILLS.md` | 演练记录（做过什么、结果如何、哪里失败） | 验收时证明「不是纸上方案」 |

**校验为什么用 git blob sha 而不是 sha256**：blob sha 由内容决定（`sha1("blob <len>\0" + content)`），换行符、编码、多一个空格都会变；而且恢复后一行 `git hash-object <path>` 就能比，不依赖额外工具，与 `docs/BACKUP_RESTORE.md` §二的锚点表同一套口径。

## 三、快照包放哪

### 首选：GitHub Release 附件

```bash
# 打 tag 作为锚点，快照作为 release 附件
git tag -a backup/2026-12-01 -m "冻结前快照 main@<sha>"
git push origin backup/2026-12-01
# 然后网页上传 zxhc-<sha>.tar.gz 到该 release
```

好处：与仓库同平台、按 tag 可追溯、不进 git 历史、可单独下载。

### 次选：本地 + 移动介质

`/workspace/backup/` 下按 `<项目>-<sha 前 8 位>.tar.gz` 命名，同时拷一份到 U 盘/网盘。
**只用本地等于没备份**（本机磁盘坏了就没了），至少要有一份离开这台机器。

### 生成快照

```bash
# 方式 A：GitHub 直出（推荐，等于远端权威状态）
gh api repos/Utopia-Hackathon/Unknow/tarball/main > zxhc-$(git rev-parse --short main).tar.gz

# 方式 B：本地 git bundle（含完整历史，能 clone 回来）
git bundle create zxhc-$(git rev-parse --short HEAD).bundle --all
# 恢复：git clone zxhc-xxxx.bundle <目标目录>
```

两者区别：tarball 只有当前快照（小、快）；bundle 含全部历史（大、可完整重建仓库）。

## 四、恢复流程

```bash
# 0. 先看有哪些快照
bash backup/restore.sh --list

# 1. 解到 ./_restore/ 供比对（不动当前工作树）
bash backup/restore.sh zxhc-6de8a0f5.tar.gz

# 2. 确认没问题再覆盖（原件自动备份到 _restore-backup-<时间戳>/）
bash backup/restore.sh zxhc-6de8a0f5.tar.gz --in-place

# 或从远端直接拉
bash backup/restore.sh --from-release --ref main

# 单文件恢复（最常用，比如 stores.json 被误改）
bash backup/restore.sh --file data/stores.json 8d88b0c4321b869afd56423fa8766a1dd7ee09d6
```

**恢复后的验证是强制项**：`restore.sh` 最后一步必调 `verify.sh`，不一致就以非 0 退出。不接受「恢复了但不知道对不对」。

## 五、什么时候要重新生成清单

改了任何被 git 跟踪的文件之后。否则 `verify.sh` 会报 [CHANGED]，看起来像出了问题。

```bash
node backup/gen-manifest.mjs HEAD > backup/MANIFEST.tsv
bash backup/verify.sh   # 应全部一致
```

建议在 PR 里连同代码改动一起提交清单更新——这样「清单」本身就是一次改动的指纹。

## 六、边界（这些不在备份范围）

- **不入库的隐私件**：队员报名信息（SOURCES S02）、报名页截图（S01）—— 由队长在个人设备保管
- **原始照片**：手机里的现场照原图。仓库只存转码后的 webp，原图丢了无法从仓库还原
- **`.env` 与令牌**：从不入库，也不该备份进仓库
- **部署环境状态**：preview/生产的环境变量、服务器配置，不在本仓库管辖内
