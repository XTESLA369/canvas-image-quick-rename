/**
 * End-to-end smoke test: bundles the real `src/main.ts` and drives it through a
 * fake Obsidian + fake DOM, verifying the whole F2 -> dialog -> rename chain.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import esbuild from 'esbuild';

// --- fake DOM -----------------------------------------------------------------

class FakeEl {
	readonly tag: string;
	readonly children: FakeEl[] = [];
	readonly classes = new Set<string>();
	readonly attrs: Record<string, unknown> = {};
	readonly listeners: Record<string, Array<(evt: unknown) => void>> = {};
	textContent = '';
	value = '';
	disabled = false;
	focused = false;
	selected = false;

	constructor(tag: string) {
		this.tag = tag;
	}

	get classList() {
		return {
			contains: (cls: string) => this.classes.has(cls),
			add: (cls: string) => this.classes.add(cls),
			remove: (cls: string) => this.classes.delete(cls),
		};
	}

	addClass(...cls: string[]): void {
		cls.forEach((c) => this.classes.add(c));
	}

	empty(): void {
		this.children.length = 0;
		this.textContent = '';
	}

	setText(text: string): void {
		this.textContent = text;
	}

	createEl(tag: string, opts?: Record<string, unknown>): FakeEl {
		const child = new FakeEl(tag);
		if (opts) {
			if (typeof opts.cls === 'string') child.addClass(...opts.cls.split(' '));
			if (typeof opts.text === 'string') child.textContent = opts.text;
			if (opts.attr) Object.assign(child.attrs, opts.attr as Record<string, unknown>);
			if (typeof opts.type === 'string') child.attrs.type = opts.type;
		}
		this.children.push(child);
		return child;
	}

	createDiv(opts?: Record<string, unknown>): FakeEl {
		return this.createEl('div', opts);
	}

	addEventListener(type: string, fn: (evt: unknown) => void): void {
		(this.listeners[type] ??= []).push(fn);
	}

	dispatch(type: string, evt: Record<string, unknown>): void {
		for (const fn of this.listeners[type] ?? []) fn(evt);
	}

	focus(): void {
		this.focused = true;
	}

	select(): void {
		this.selected = true;
	}

	contains(el: unknown): boolean {
		return el === this || this.children.some((c) => c.contains(el));
	}
}

// --- fake Obsidian ------------------------------------------------------------

interface Harness {
	state: {
		notices: string[];
		modal: { inputEl?: FakeEl; submitBtn?: FakeEl; onOpen(): void; onClose(): void } | null;
		savedData: unknown;
	};
	renames: Array<[string, string]>;
	plugin: Record<string, unknown>;
	keydown: (evt: Record<string, unknown>) => void;
	node: Record<string, unknown>;
	canvas: Record<string, unknown>;
}

function fakeEvent(over: Record<string, unknown> = {}) {
	const calls: string[] = [];
	return {
		calls,
		evt: {
			key: 'F2',
			preventDefault: () => calls.push('preventDefault'),
			stopPropagation: () => calls.push('stopPropagation'),
			stopImmediatePropagation: () => calls.push('stopImmediatePropagation'),
			...over,
		},
	};
}

function chainable(): Record<string, unknown> {
	const chain: Record<string, unknown> = {};
	for (const method of ['addOption', 'setValue', 'onChange', 'setLimits']) {
		chain[method] = () => chain;
	}
	return chain;
}

async function boot(options: { selected?: unknown[] } = {}): Promise<Harness> {
	const state = {
		notices: [] as string[],
		modal: null as Harness['state']['modal'],
		savedData: null as unknown,
	};
	const renames: Array<[string, string]> = [];
	const files: Record<string, unknown> = {};

	// --- obsidian module mock ---
	const obsidianMock = {
		Plugin: class {
			app: unknown;
			manifest: unknown;
			commands: unknown[] = [];
			cleanups: Array<() => void> = [];
			tab: unknown;
			constructor(app: unknown, manifest: unknown) {
				this.app = app;
				this.manifest = manifest;
			}
			addCommand(cmd: unknown) {
				this.commands.push(cmd);
				return cmd;
			}
			registerEvent() {
				return undefined;
			}
			register(fn: () => void) {
				this.cleanups.push(fn);
			}
			addSettingTab(tab: unknown) {
				this.tab = tab;
			}
			async loadData() {
				return state.savedData;
			}
			async saveData(data: unknown) {
				state.savedData = data;
			}
		},
		PluginSettingTab: class {
			app: unknown;
			plugin: unknown;
			containerEl = new FakeEl('div');
			constructor(app: unknown, plugin: unknown) {
				this.app = app;
				this.plugin = plugin;
			}
		},
		Setting: class {
			containerEl: FakeEl;
			constructor(containerEl: FakeEl) {
				this.containerEl = containerEl;
			}
			setName() {
				return this;
			}
			setDesc() {
				return this;
			}
			setHeading() {
				return this;
			}
			addToggle(cb: (t: unknown) => void) {
				cb(chainable());
				return this;
			}
			addDropdown(cb: (d: unknown) => void) {
				cb(chainable());
				return this;
			}
		},
		Modal: class {
			app: unknown;
			modalEl = new FakeEl('div');
			contentEl = new FakeEl('div');
			scope = { register: () => undefined };
			constructor(app: unknown) {
				this.app = app;
			}
			open() {
				state.modal = this as unknown as Harness['state']['modal'];
				(this as unknown as { onOpen(): void }).onOpen();
			}
			close() {
				state.modal = null;
				(this as unknown as { onClose(): void }).onClose();
			}
		},
		Notice: class {
			constructor(message: string) {
				state.notices.push(message);
			}
		},
		Menu: class {},
		TFile: class {},
		normalizePath: (path: string) => path.replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
	};

	// --- fake file / node / canvas ---
	const imageFile = {
		path: 'pics/Snipaste_2026-12-29_18-38-57.png',
		name: 'Snipaste_2026-12-29_18-38-57.png',
		basename: 'Snipaste_2026-12-29_18-38-57',
		extension: 'png',
	};

	files[imageFile.path] = imageFile;

	const nodeEl = new FakeEl('div');
	const containerEl = new FakeEl('div');
	containerEl.children.push(nodeEl);

	const node: Record<string, unknown> = {
		id: 'node-1',
		file: imageFile,
		subpath: '',
		nodeEl,
		setFilePath: (file: unknown, subpath: string, force: boolean) => {
			node.file = file;
			node.subpath = subpath;
			node.lastForce = force;
		},
	};
	const canvas: Record<string, unknown> = {
		selection: new Set(options.selected ?? [node]),
		requestSave: () => {
			canvas.saved = ((canvas.saved as number) ?? 0) + 1;
		},
		getFilePathToStore: (file: { name: string }) => `pics/${file.name}`,
		markDirty: () => undefined,
	};
	const view = {
		containerEl,
		canvas,
		file: { path: 'boards/board.canvas' },
		getViewType: () => 'canvas',
	};
	const leaf = { view };

	const app = {
		workspace: {
			getLeavesOfType: (type: string) => (type === 'canvas' ? [leaf] : []),
			getMostRecentLeaf: () => leaf,
			activeLeaf: leaf,
			on: () => ({}),
		},
		vault: {
			getAbstractFileByPath: (path: string) => (files as Record<string, unknown>)[path] ?? null,
		},
		fileManager: {
			renameFile: async (file: { path: string; name: string }, newPath: string) => {
				renames.push([file.path, newPath]);
				delete files[file.path];
				files[newPath] = { ...file, path: newPath, name: newPath.split('/').pop() };
			},
		},
		viewRegistry: { getTypeByExtension: () => null },
	};

	// --- fake window / document ---
	const winListeners: Record<string, Array<(evt: unknown) => void>> = {};
	const fakeWindow = {
		addEventListener: (type: string, fn: (evt: unknown) => void) => {
			(winListeners[type] ??= []).push(fn);
		},
		removeEventListener: () => undefined,
		setTimeout: (fn: () => void) => fn(),
		document: undefined as unknown,
	};
	const fakeDocument = {
		activeElement: nodeEl,
		body: { tag: 'body' },
		documentElement: { tag: 'html' },
		querySelector: () => null,
	};
	fakeWindow.document = fakeDocument;
	(globalThis as Record<string, unknown>).document = fakeDocument;
	(globalThis as Record<string, unknown>).window = fakeWindow;

	const bundle = await esbuild.build({
		entryPoints: ['src/main.ts'],
		bundle: true,
		format: 'cjs',
		platform: 'node',
		target: 'es2018',
		external: ['obsidian'],
		write: false,
		logLevel: 'silent',
	});
	const code = bundle.outputFiles[0].text;

	const moduleShim = { exports: {} as Record<string, unknown> };
	const requireShim = (name: string): unknown => {
		if (name === 'obsidian') return obsidianMock;
		throw new Error(`unexpected require: ${name}`);
	};
	new Function('module', 'exports', 'require', code)(moduleShim, moduleShim.exports, requireShim);

	const PluginClass = moduleShim.exports.default as new (app: unknown, manifest: unknown) => Record<string, unknown> & {
		onload(): Promise<void>;
	};
	const plugin = new PluginClass(app, { id: 'canvas-image-quick-rename' });
	await plugin.onload();

	return {
		state,
		renames,
		plugin,
		canvas,
		node,
		keydown: (evt) => {
			for (const fn of winListeners.keydown ?? []) fn(evt);
		},
	};
}

// --- tests --------------------------------------------------------------------

test('F2 opens the dialog with the parsed timestamp and renames on Enter', async () => {
	const h = await boot();

	const { evt, calls } = fakeEvent();
	h.keydown(evt);

	assert.deepEqual(calls, ['preventDefault', 'stopPropagation', 'stopImmediatePropagation']);
	assert.ok(h.state.modal, 'dialog should be open');
	const inputEl = h.state.modal?.inputEl as FakeEl;
	assert.equal(inputEl.value, '2026-12-29_18-38-57');
	assert.equal(inputEl.selected, true, 'the pre-filled name should be selected');

	// Type a real name and confirm.
	inputEl.value = '变压器接线图';
	inputEl.dispatch('input', {});
	inputEl.dispatch('keydown', {
		key: 'Enter',
		preventDefault: () => undefined,
		stopPropagation: () => undefined,
	});
	await new Promise((r) => setTimeout(r, 0));

	assert.deepEqual(h.renames, [['pics/Snipaste_2026-12-29_18-38-57.png', 'pics/变压器接线图.png']]);
	assert.equal(h.node.lastForce, true, 'the canvas node must be refreshed');
	assert.equal(h.canvas.saved, 1, 'the canvas must be asked to save');
	assert.equal(h.state.modal, null, 'the dialog closes after a successful rename');
	assert.match(h.state.notices.join(' '), /变压器接线图/);
});

test('Esc closes the dialog without renaming', async () => {
	const h = await boot();
	h.keydown(fakeEvent().evt);

	const inputEl = h.state.modal?.inputEl as FakeEl;
	inputEl.dispatch('keydown', {
		key: 'Escape',
		preventDefault: () => undefined,
		stopPropagation: () => undefined,
	});
	await new Promise((r) => setTimeout(r, 0));

	assert.deepEqual(h.renames, []);
	assert.equal(h.state.modal, null);
});

test('an invalid name keeps the dialog open and explains why', async () => {
	const h = await boot();
	h.keydown(fakeEvent().evt);

	const modal = h.state.modal as unknown as { inputEl: FakeEl; errorEl: FakeEl };
	modal.inputEl.value = 'a/b';
	modal.inputEl.dispatch('input', {});
	assert.match(modal.errorEl.textContent, /不能包含/);

	modal.inputEl.dispatch('keydown', {
		key: 'Enter',
		preventDefault: () => undefined,
		stopPropagation: () => undefined,
	});
	await new Promise((r) => setTimeout(r, 0));

	assert.deepEqual(h.renames, []);
	assert.ok(h.state.modal, 'dialog stays open on invalid input');
});

test('F2 with nothing selected is left to Obsidian', async () => {
	const h = await boot({ selected: [] });
	const { evt, calls } = fakeEvent();
	h.keydown(evt);

	assert.deepEqual(calls, [], 'no preventDefault: Obsidian keeps its own F2 handling');
	assert.equal(h.state.modal, null);
});

test('the rename command is registered and reports availability', async () => {
	const h = await boot();
	const commands = h.plugin.commands as Array<{ id: string; checkCallback(c: boolean): boolean }>;
	const command = commands.find((c) => c.id === 'rename-selected-image');
	assert.ok(command, 'command registered');
	assert.equal(command?.checkCallback(true), true);
	assert.equal(command?.checkCallback(false), true);
	assert.ok(h.state.modal, 'running the command opens the same dialog');
});

test('the settings tab renders without throwing', async () => {
	const h = await boot();
	const tab = h.plugin.tab as { display(): void; containerEl: FakeEl };
	tab.display();
	assert.ok(tab.containerEl.children.length > 0);
});

test('declarative settings definitions cover every setting and round-trip values', async () => {
	const h = await boot();
	const tab = h.plugin.tab as {
		getSettingDefinitions(): Array<{ heading?: string; items?: Array<Record<string, unknown>> }>;
		getControlValue(key: string): unknown;
		setControlValue(key: string, value: unknown): Promise<void>;
	};

	const definitions = tab.getSettingDefinitions();
	const controls = definitions
		.flatMap((group) => group.items ?? [])
		.map((item) => item.control as { key: string; type: string; defaultValue?: unknown } | undefined)
		.filter((control): control is { key: string; type: string; defaultValue?: unknown } => !!control);

	assert.deepEqual(controls.map((c) => c.key).sort(), ['enableF2', 'prefill', 'scope', 'showNotice']);
	assert.deepEqual(
		controls.map((c) => c.type).sort(),
		['dropdown', 'dropdown', 'toggle', 'toggle'],
	);

	// the defaults advertised to Obsidian must match the real defaults
	const byKey = new Map(controls.map((c) => [c.key, c.defaultValue]));
	assert.equal(byKey.get('enableF2'), true);
	assert.equal(byKey.get('scope'), 'image');
	assert.equal(byKey.get('prefill'), 'parsed');
	assert.equal(byKey.get('showNotice'), true);

	// values round-trip through get/setControlValue
	assert.equal(tab.getControlValue('enableF2'), true);
	await tab.setControlValue('enableF2', false);
	assert.equal(tab.getControlValue('enableF2'), false);
	assert.equal((h.state.savedData as { enableF2: boolean }).enableF2, false);

	// nonsense values are sanitised instead of stored
	await tab.setControlValue('scope', 'nonsense');
	assert.equal(tab.getControlValue('scope'), 'image');
	await tab.setControlValue('prefill', 'nonsense');
	assert.equal(tab.getControlValue('prefill'), 'parsed');
});
