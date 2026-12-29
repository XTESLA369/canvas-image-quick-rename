import { App, Modal, TFile, normalizePath } from 'obsidian';

import {
	buildFileName,
	exceedsPathLimit,
	parseImageName,
	parentFolderOf,
	type NameKind,
} from './naming.ts';
import type { CiqrSettings } from './settings.ts';
import { findNameConflict } from './targeting.ts';

const SOURCE_LABEL: Record<NameKind, string> = {
	snipaste: ' Snipaste 截图',
	'pasted-image': '粘贴图片',
	capture: '截图工具',
	timestamp: '时间戳',
	other: '时间戳',
};

export interface RenameDialogOptions {
	file: TFile;
	settings: CiqrSettings;
	/** Performs the actual rename. Throw to surface the message inside the dialog. */
	onRename: (newPath: string) => Promise<void>;
	onClosed?: () => void;
}

export class ImageRenameModal extends Modal {
	private readonly opts: RenameDialogOptions;
	private inputEl!: HTMLInputElement;
	private previewEl!: HTMLElement;
	private errorEl!: HTMLElement;
	private submitBtn!: HTMLButtonElement;
	private busy = false;

	constructor(app: App, opts: RenameDialogOptions) {
		super(app);
		this.opts = opts;
	}

	onOpen(): void {
		const { contentEl, modalEl } = this;
		const { file, settings } = this.opts;

		modalEl.addClass('ciqr-dialog');
		contentEl.empty();
		contentEl.createEl('h3', { text: '重命名图片', cls: 'ciqr-dialog-title' });

		const parsed = parseImageName(file.basename);
		const initial =
			settings.prefill === 'original'
				? file.basename
				: settings.prefill === 'empty'
					? ''
					: parsed.suggestion;

		this.inputEl = contentEl.createEl('input', {
			type: 'text',
			cls: 'ciqr-dialog-input',
			attr: {
				spellcheck: 'false',
				autocomplete: 'off',
				autocapitalize: 'off',
				placeholder: file.name,
			},
		});
		this.inputEl.value = initial;

		this.previewEl = contentEl.createDiv({ cls: 'ciqr-dialog-preview' });
		this.errorEl = contentEl.createDiv({ cls: 'ciqr-dialog-error' });

		const meta = contentEl.createDiv({ cls: 'ciqr-dialog-meta' });
		meta.createDiv({ cls: 'ciqr-dialog-meta-row', text: `原文件名：${file.name}` });
		const folder = parentFolderOf(file.path);
		meta.createDiv({ cls: 'ciqr-dialog-meta-row', text: `所在目录：${folder || '（库根目录）'}` });
		if (parsed.parts) {
			meta.createDiv({
				cls: 'ciqr-dialog-meta-row ciqr-dialog-meta-dim',
				text: `识别到${SOURCE_LABEL[parsed.kind] ?? '时间戳'}命名`,
			});
		}

		const actions = contentEl.createDiv({ cls: 'ciqr-dialog-actions' });
		const cancelBtn = actions.createEl('button', { text: '取消' });
		cancelBtn.onclick = () => this.close();
		this.submitBtn = actions.createEl('button', { text: '重命名', cls: 'mod-cta' });
		this.submitBtn.onclick = () => void this.submit();

		this.inputEl.addEventListener('input', () => this.refresh());
		this.inputEl.addEventListener('keydown', (evt) => {
			// Keep Obsidian's global hotkeys / canvas scope out of the dialog.
			evt.stopPropagation();
			if (evt.key === 'Enter') {
				evt.preventDefault();
				void this.submit();
			} else if (evt.key === 'Escape') {
				evt.preventDefault();
				this.close();
			}
		});

		this.refresh();
		window.setTimeout(() => {
			this.inputEl.focus();
			this.inputEl.select();
		}, 0);
	}

	onClose(): void {
		this.contentEl.empty();
		this.opts.onClosed?.();
	}

	private refresh(): void {
		const { file } = this.opts;
		const result = buildFileName(this.inputEl.value, file.extension);
		if (!result.ok) {
			this.previewEl.setText('');
			this.errorEl.setText(result.error);
			return;
		}
		this.errorEl.setText('');
		this.previewEl.setText(
			result.name === file.name ? `→ ${result.name}（未修改）` : `→ ${result.name}`,
		);
	}

	private showError(message: string): void {
		this.errorEl.setText(message);
	}

	private async submit(): Promise<void> {
		if (this.busy) return;
		const { file } = this.opts;

		const result = buildFileName(this.inputEl.value, file.extension);
		if (!result.ok) {
			this.showError(result.error);
			this.inputEl.focus();
			return;
		}
		if (result.name === file.name) {
			this.close();
			return;
		}

		const folder = parentFolderOf(file.path);
		const newPath = normalizePath(folder ? `${folder}/${result.name}` : result.name);

		const conflict = findNameConflict(this.app.vault, newPath, file);
		if (conflict) {
			this.showError(`目标位置已存在同名文件：${conflict.path.split('/').pop() ?? result.name}`);
			return;
		}
		if (exceedsPathLimit(newPath)) {
			this.showError('路径过长（Windows 上限约 260 字符），请换一个短一点的名字');
			return;
		}

		this.busy = true;
		this.submitBtn.disabled = true;
		try {
			await this.opts.onRename(newPath);
			this.close();
		} catch (err) {
			this.busy = false;
			this.submitBtn.disabled = false;
			this.showError(err instanceof Error ? err.message : String(err));
			this.inputEl.focus();
		}
	}
}
