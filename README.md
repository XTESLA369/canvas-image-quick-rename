# Canvas Image Quick Rename

Rename image nodes right inside **Canvas**: select an image, press **F2**, type a name, hit Enter.
Built for screenshots that arrive with useless timestamp names (`Snipaste_2026-12-29_18-38-57.png`,
`Pasted image 20261229183857.png`, `屏幕截图 2026-12-29 183857.png`, …).

Works on Windows, macOS and Linux.

## Features

- **F2 to rename** the selected image node in Canvas — the input is pre-filled and pre-selected,
  Enter confirms, Esc cancels.
- **Never steals F2** from the rest of Obsidian: if the focus is not inside a Canvas (file explorer,
  editor, …), or the selection is a text card / several nodes, F2 is left completely untouched.
- **Smart pre-fill**: recognises Snipaste, Obsidian's `Pasted image`, Windows Snipping Tool, WeChat / QQ,
  `Screenshot_…`, `IMG_…` and bare timestamps, and proposes `2026-12-29_18-38-57`. Meaningful names
  (`项目A_20261229183857`) are never stripped.
- **Right-click menu** on an image node → “Rename image…” (重命名图片…).
- **Command palette** entry, so you can bind any other hotkey.
- **All links stay valid**: renames go through Obsidian's own `fileManager.renameFile`, so embeds in notes
  and in other Canvas files are updated.
- **Input validation**: empty names, `\ / : * ? " < > |`, `#`/`^` (they break wiki links), Windows device
  names (`CON`, `COM1`, also as `CON.foo`), trailing dots, over-long names and name collisions — including
  the case-insensitive ones that Windows and macOS actually enforce on disk.
- Works in popout windows.

## Install

Community plugin browser: **Settings → Community plugins → Browse → “Canvas Image Quick Rename” → Install → Enable**.

Manually: copy `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/XTESLA369/canvas-image-quick-rename/releases/latest) into
`<vault>/.obsidian/plugins/canvas-image-quick-rename/` and enable the plugin.

## Usage

1. Paste or drag an image into a Canvas — the new node ends up selected.
2. Press **F2**.
3. Type the name and press **Enter** (`Esc` cancels). Leaving the name unchanged is a no-op.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| Take over F2 for image nodes in Canvas | on | Turn off to use only the command / context menu |
| Scope | images only | Switch to “all file nodes” to also rename PDFs, audio, … dragged into a Canvas |
| Dialog pre-fill | parsed timestamp | Or the current file name, or empty |
| Notice after renaming | on | Toast with the new name and folder |

## Development

```bash
npm install
npm run dev      # esbuild watch -> main.js
npm test         # node --test, 42 cases (naming, F2 routing, end-to-end smoke)
npm run build    # tsc --noEmit + production build
bash install.sh "/path/to/Vault"   # build and install into a vault (or set OBSIDIAN_VAULT)
```

```
src/
  main.ts            plugin entry: F2 interception, commands, context menu, settings, rename
  targeting.ts       pure logic: should F2 be taken over, which node is hit (unit tested)
  canvas-bridge.ts   defensive wrapper around Canvas internals
  naming.ts          screenshot name parsing + file name validation (unit tested)
  rename-modal.ts    the rename dialog
  settings.ts        settings shape
test/                node --test files (Node runs the .ts directly)
```

### Undocumented Obsidian APIs

Canvas has no public API. Every internal member used here was verified against the bundled `app.js` of
Obsidian 1.16.x and is accessed optionally, so a future change can only degrade the feature, never crash:

| Purpose | Member |
| --- | --- |
| Find the Canvas view | `workspace.getLeavesOfType('canvas')`, `workspace.getMostRecentLeaf()` |
| Current selection | `canvas.selection` (`Set<CanvasNode>`), fallback `.canvas-node.is-selected` |
| File behind a node | `node.file` (`TFile`) |
| Refresh after rename | `node.setFilePath(file, subpath, true)`, fallback `node.setData({...})` |
| Save | `canvas.markDirty(node)`, `canvas.requestSave()` |
| Context menu event | `workspace.trigger('canvas:node-menu', menu, node)` |

## Known limitations

- One node at a time; with several nodes selected F2 is not intercepted.
- Renames the file only — it never moves it to another folder or converts the format.
- `#` and `^` are rejected on purpose (they break wiki links).

## 中文说明

在 **Canvas** 里选中图片节点按 **F2** 直接重命名这张图：`Snipaste_2026-12-29_18-38-57.png`、
`Pasted image 20261229183857.png`、`屏幕截图 2026-12-29 183857.png` 这类文件名会被解析成
`2026-12-29_18-38-57` 预填进输入框（已全选，直接打字覆盖），回车确认、Esc 取消。

- 只在「焦点在 Canvas 内 + 恰好选中一个图片节点」时接管 F2，其余情况 F2 仍归 Obsidian 原生使用。
- 另外提供：图片节点右键 → 「重命名图片…」；命令面板「重命名 Canvas 中选中的图片」（可自行绑定快捷键）。
- 改名走 Obsidian 官方 `fileManager.renameFile`，库内所有引用（其他 Canvas、笔记里的 `![[...]]`）同步更新。
- 校验：空名、`\ / : * ? " < > |`、`#`/`^`、Windows 保留名（含 `CON.foo` 形式）、结尾点号、超长名、
  同名冲突（含 Windows/macOS 的大小写不敏感冲突）。
- 设置项：是否接管 F2、接管范围（仅图片 / 所有文件节点）、输入框预填内容、改名后是否提示。

## License

MIT
