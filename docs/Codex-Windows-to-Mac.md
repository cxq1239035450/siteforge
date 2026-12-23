# Codex 免重复登录指南（Windows → MacBook）

**只复制 `auth.json`。无需复制 `auth.json.lock`、`auth.lock` 或整个 `.codex` 文件夹。**

本指南适用于将自己的 Codex 登录状态迁移到自己的 MacBook。`auth.json` 含有访问令牌，请像保管密码一样保管它。建议用自己的加密 U 盘传输，避免通过聊天、邮件或代码仓库传送。

OpenAI 将复制登录缓存列为无浏览器环境下的备用方案。Mac 桌面端能否直接登录，取决于客户端是否读取该文件以及凭证是否仍然有效。

## 1. 在 Windows 上复制文件

1. 关闭 Codex 和正在运行的 Codex 终端会话。
2. 按 **Win + R** 打开“运行”，粘贴下面的路径并按回车。

   ```text
   %USERPROFILE%\.codex
   ```

3. 在资源管理器中选择“查看 → 显示 → 文件扩展名”，确认完整文件名为 `auth.json`。
4. 将这个文件复制到自己的加密 U 盘，安全弹出后接入 MacBook。

如果找不到 `auth.json`，登录信息可能保存在系统凭据库中。直接在 Mac 上使用第 5 节的登录方式即可。

## 2. 在 MacBook 上打开目标文件夹

1. 安装并打开一次 Codex。按 **⌘ Command + Q** 退出应用，并关闭正在运行的 Codex 终端会话。
2. 打开“访达”（Finder），按 **⇧ Shift + ⌘ Command + G** 打开“前往文件夹”。
3. 粘贴下面的路径并按回车。`~` 代表当前 Mac 用户的个人文件夹，无需填写用户名。

   ```text
   ~/.codex/
   ```

如果访达提示找不到文件夹，按 **⌘ Command + 空格**，搜索并打开“终端”，依次执行以下两行命令来创建并打开目录。

```bash
mkdir -p ~/.codex
open ~/.codex
```

## 3. 放入文件并设置权限

1. 如果 Mac 的 `.codex` 文件夹里已有 `auth.json`，先将原文件改名为 `auth.json.backup`。如果备份名已被占用，请另选一个名称，保留原有备份。
2. 在访达中选中 U 盘上的 `auth.json`，按 **⌘ Command + C**。切换到刚才打开的 `.codex` 文件夹，按 **⌘ Command + V**。
3. 确认最终路径为 `~/.codex/auth.json`。如果看到 `auth.json.json` 或 `auth (1).json`，请修正文件名。
4. 打开 Mac 的“终端”，运行以下命令，将文件读写权限限制为当前用户。

   ```bash
   chmod 600 ~/.codex/auth.json
   ```

## 4. 验证登录

重新打开 Codex，点击头像，确认账号和工作区正确。若能直接进入并正常使用，迁移就完成了。删除 U 盘上的凭证副本，以及确认不再需要的旧凭证备份。

## 5. 如果仍然提示登录

- **检查路径**。在访达中按 **⇧ Shift + ⌘ Command + G**，输入 `~/.codex/`，确认文件直接放在这个目录里。无需补复制任何 `.lock` 文件。
- **恢复原有凭证**。如果之前做过备份，先退出 Codex，将本次复制的文件移出该目录，再把备份改回 `auth.json`。妥善删除不再使用的凭证副本。
- **通过浏览器登录**。如果客户端使用系统钥匙串，或复制的凭证已经失效，请在桌面端点击“继续”或“使用 ChatGPT 登录”，按浏览器提示完成授权。正常登录后，客户端通常会自动保存并续用登录状态。

## 官方参考

- [OpenAI 说明登录缓存、凭证存储与迁移的适用范围](https://developers.openai.com/codex/auth/)
- [Apple 说明如何在访达中前往指定文件夹](https://support.apple.com/zh-cn/guide/mac-help/mchlp1236/mac)
