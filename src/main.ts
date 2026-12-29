import {
	App,
	Menu,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
	type EventRef,
	type SettingDefinitionItem,
} from 'obsidian';

import {
	asTFile,
	findCanvasView,
	getCanvas,
	type CanvasLike,
	type CanvasNodeLike,
} from './canvas-bridge.ts';
import { parentFolderOf } from './naming.ts';
import { ImageRenameModal } from './rename-modal.ts';
import { DEFAULT_SETTINGS, type CiqrSettings } from './settings.ts';
import { canRenameFile, isRenameKey, resolveTarget, type RenameTarget } from './targeting.ts';

export default class CanvasImageQuickRenamePlugin extends Plugin {
	settings: CiqrSettings = { ...DEFAULT_SETTINGS };

	private dialog: ImageRenameModal | null = null;
	private readonly keyWindows = new Set<Window>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addSettingTab(new CiqrSettingTab(this.app, this));

		this.addCommand({
			id: 'rename-selected-image',
			name: '重命名 Canvas 中选中的图片',
			checkCallback: (checking) => {
				const target = this.resolve({ requireFocus: false });
				if (!target) return false;
				if (!checking) this.openDialog(target);
				return true;
			},
		});

		// Right-click menu on a canvas node: "重命名图片…".
		// (`canvas:node-menu` is an undocumented event, hence the cast.)
		const workspace = this.app.workspace as unknown as {
			on(name: string, callback: (...data: unknown[]) => unknown, ctx?: unknown): EventRef;
		};
		this.registerEvent(
			workspace.on('canvas:node-menu', (...args: unknown[]) => {
				this.addCanvasMenuItem(args[0] as Menu | undefined, args[1]);
			}),
		);

		// F2 has to be caught in the capture phase, otherwise it never reaches us:
		// Obsidian's own hotkey manager listens on `window` in the bubble phase.
		this.attachKeyHandler(window);
		this.registerEvent(
			this.app.workspace.on('window-open', (_workspaceWindow, popoutWindow) => {
				this.attachKeyHandler(popoutWindow);
			}),
		);
	}

	/** Listen for F2 in the main window and in any popout window. */
	private attachKeyHandler(win: Window): void {
		if (this.keyWindows.has(win)) return;
		this.keyWindows.add(win);
		const handler = (evt: Event): void => this.onKeyDown(evt as KeyboardEvent, win);
		win.addEventListener('keydown', handler, true);
		this.register(() => {
			win.removeEventListener('keydown', handler, true);
			this.keyWindows.delete(win);
		});
	}

	// --- F2 interception ---------------------------------------------------

	private readonly onKeyDown = (evt: KeyboardEvent, win?: Window): void => {
		if (!this.settings.enableF2) return;
		if (!isRenameKey(evt)) return;
		if (this.dialog) return;

		const target = this.resolve({ requireFocus: true, win: win ?? null });
		if (!target) return; // not our business — let Obsidian handle F2 normally

		evt.preventDefault();
		evt.stopPropagation();
		evt.stopImmediatePropagation();
		this.openDialog(target);
	};

	private resolve(options: { requireFocus: boolean; win?: Window | null }): RenameTarget | null {
		return resolveTarget(this.app, {
			requireFocus: options.requireFocus,
			scope: this.settings.scope,
			win: options.win ?? null,
		});
	}

	// --- dialogs -----------------------------------------------------------

	private openDialog(target: RenameTarget): void {
		if (this.dialog) return;
		const dialog = new ImageRenameModal(this.app, {
			file: target.file,
			settings: this.settings,
			onRename: async (newPath) => this.performRename(target, newPath),
			onClosed: () => {
				if (this.dialog === dialog) this.dialog = null;
			},
		});
		this.dialog = dialog;
		dialog.open();
	}

	private addCanvasMenuItem(menu: Menu | undefined, rawNode: unknown): void {
		const node = rawNode as (CanvasNodeLike & { canvas?: CanvasLike }) | null | undefined;
		const file = asTFile(node?.file);
		if (!menu || !node || !file) return;
		if (!canRenameFile(this.app, file, this.settings.scope)) return;

		menu.addItem((item) =>
			item
				.setTitle('重命名图片…')
				.setIcon('lucide-pencil')
				.onClick(() => {
					const canvas = node.canvas ?? getCanvas(findCanvasView(this.app));
					if (!canvas) {
						new Notice('没有找到该节点所在的 Canvas');
						return;
					}
					this.openDialog({ canvas, node, file });
				}),
		);
	}

	// --- rename ------------------------------------------------------------

	private async performRename(target: RenameTarget, newPath: string): Promise<void> {
		const { file } = target;

		// Obsidian rewrites every link to the file — markdown embeds *and* the
		// `.canvas` JSON files that reference it.
		await this.app.fileManager.renameFile(file, newPath);

		const renamed = asTFile(this.app.vault.getAbstractFileByPath(newPath));
		if (renamed) this.refreshCanvasNode(target, renamed);

		if (this.settings.showNotice) {
			const folder = parentFolderOf(newPath);
			new Notice(`已重命名：${renamed?.name ?? newPath}${folder ? ` · ${folder}` : ''}`);
		}
	}

	/**
	 * Obsidian updates the `.canvas` file on disk, but the node of the *open*
	 * canvas still points at the old path until the file is re-read. Fix it in
	 * memory so the canvas stays correct even if the user saves immediately.
	 */
	private refreshCanvasNode(target: RenameTarget, newFile: TFile): void {
		const { node, canvas } = target;
		try {
			if (typeof node.setFilePath === 'function') {
				node.setFilePath(newFile, node.subpath ?? '', true);
			} else if (typeof node.setData === 'function') {
				const storedPath = canvas.getFilePathToStore?.(newFile) ?? newFile.path;
				node.setData({ ...(node.getData?.() ?? {}), file: storedPath });
				canvas.markDirty?.(node);
			}
			canvas.requestSave?.();
		} catch (err) {
			console.warn('[canvas-image-quick-rename] 无法刷新 Canvas 节点', err);
		}
	}

	// --- settings ----------------------------------------------------------

	async loadSettings(): Promise<void> {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<CiqrSettings> | null,
		);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

class CiqrSettingTab extends PluginSettingTab {
	private readonly plugin: CanvasImageQuickRenamePlugin;

	constructor(app: App, plugin: CanvasImageQuickRenamePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Declarative settings (Obsidian 1.13+): rendered by Obsidian itself and
	 * indexed by the settings search.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: 'F2 快捷重命名',
				items: [
					{
						name: '在 Canvas 中按 F2 时接管图片节点',
						desc: '只有焦点在 Canvas 内、且恰好选中一个图片节点时才会接管；其他情况 F2 仍是 Obsidian 原生行为。',
						aliases: ['F2', 'rename', '重命名', '图片', 'canvas'],
						control: { type: 'toggle', key: 'enableF2', defaultValue: DEFAULT_SETTINGS.enableF2 },
					},
					{
						name: '接管范围',
						desc: '默认只接管图片；选择“所有文件节点”后，PDF、音频等拖进 Canvas 的文件也能用 F2 改名。',
						aliases: ['scope', 'pdf', '范围'],
						control: {
							type: 'dropdown',
							key: 'scope',
							defaultValue: DEFAULT_SETTINGS.scope,
							options: { image: '仅图片', 'any-file': '所有文件节点' },
						},
					},
					{
						name: '输入框预填内容',
						desc: '打开对话框时输入框里的初始内容，默认会把 Snipaste_ / Pasted image 前缀去掉，只留时间戳。',
						aliases: ['prefill', 'snipaste', '时间戳', '预填'],
						control: {
							type: 'dropdown',
							key: 'prefill',
							defaultValue: DEFAULT_SETTINGS.prefill,
							options: {
								parsed: '解析后的时间戳（推荐）',
								original: '当前文件名',
								empty: '留空',
							},
						},
					},
					{
						name: '重命名后弹出提示',
						desc: '改名成功后右上角提示新文件名与所在目录。',
						aliases: ['notice', '提示'],
						control: { type: 'toggle', key: 'showNotice', defaultValue: DEFAULT_SETTINGS.showNotice },
					},
				],
			},
			{
				type: 'group',
				heading: '使用方式',
				items: [
					{
						name: '1. 选中图片后按 F2',
						desc: '在 Canvas 里粘贴或拖入图片，节点会自动处于选中状态；按 F2 弹出输入框，回车确认、Esc 取消。',
					},
					{
						name: '2. 其它入口',
						desc: '右键点击图片节点 →“重命名图片…”；或在命令面板执行“重命名 Canvas 中选中的图片”（可自行绑定快捷键）。',
					},
					{
						name: '3. 引用会自动更新',
						desc: '改名走的是 Obsidian 官方改名流程，库内其它 Canvas、笔记里的嵌入都会同步更新。',
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		const settings = this.plugin.settings;
		switch (key) {
			case 'enableF2':
				return settings.enableF2;
			case 'scope':
				return settings.scope;
			case 'prefill':
				return settings.prefill;
			case 'showNotice':
				return settings.showNotice;
			default:
				return undefined;
		}
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings;
		switch (key) {
			case 'enableF2':
				settings.enableF2 = value === true;
				break;
			case 'scope':
				settings.scope = value === 'any-file' ? 'any-file' : 'image';
				break;
			case 'prefill':
				settings.prefill = value === 'original' || value === 'empty' ? value : 'parsed';
				break;
			case 'showNotice':
				settings.showNotice = value === true;
				break;
			default:
				return;
		}
		await this.plugin.saveSettings();
	}

	/** Fallback for Obsidian < 1.13, which knows nothing about the definitions above. */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName('F2 快捷重命名').setHeading();

		new Setting(containerEl)
			.setName('在 Canvas 中按 F2 时接管图片节点')
			.setDesc('只有焦点在 Canvas 内、且恰好选中一个图片节点时才会接管；其他情况 F2 仍是 Obsidian 原生行为。')
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.enableF2).onChange(async (value) => {
					await this.setControlValue('enableF2', value);
				}),
			);

		new Setting(containerEl)
			.setName('接管范围')
			.setDesc('默认只接管图片；选择“所有文件节点”后，PDF、音频等拖进 Canvas 的文件也能用 F2 改名。')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('image', '仅图片')
					.addOption('any-file', '所有文件节点')
					.setValue(this.plugin.settings.scope)
					.onChange(async (value) => {
						await this.setControlValue('scope', value);
					}),
			);

		new Setting(containerEl)
			.setName('输入框预填内容')
			.setDesc(
				'打开对话框时输入框里的初始内容，默认会把 Snipaste_ / Pasted image 前缀去掉，只留时间戳。',
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption('parsed', '解析后的时间戳（推荐）')
					.addOption('original', '当前文件名')
					.addOption('empty', '留空')
					.setValue(this.plugin.settings.prefill)
					.onChange(async (value) => {
						await this.setControlValue('prefill', value);
					}),
			);

		new Setting(containerEl).setName('重命名后弹出提示').addToggle((toggle) =>
			toggle.setValue(this.plugin.settings.showNotice).onChange(async (value) => {
				await this.setControlValue('showNotice', value);
			}),
		);

		new Setting(containerEl).setName('使用方式').setHeading();
		const help = containerEl.createDiv({ cls: 'ciqr-settings-help' });
		help.createEl('p', {
			text: '1. 在 Canvas 里粘贴或拖入图片，图片节点会自动处于选中状态。',
		});
		help.createEl('p', { text: '2. 按 F2 弹出重命名输入框，回车确认、Esc 取消。' });
		help.createEl('p', {
			text: '3. 也可以右键点击图片节点 → “重命名图片…”，或在命令面板里执行 “重命名 Canvas 中选中的图片”（可自行绑定快捷键）。',
		});
		help.createEl('p', {
			text: '重命名走的是 Obsidian 官方的改名流程，库内所有对这张图片的引用（其他 Canvas、笔记里的嵌入）都会同步更新。',
		});
	}
}
