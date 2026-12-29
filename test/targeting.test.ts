import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import {
	canRenameFile,
	findNameConflict,
	isRenameKey,
	resolveTarget,
} from '../src/targeting.ts';
import { findCanvasView, selectedNodes } from '../src/canvas-bridge.ts';

// --- a very small fake DOM / Obsidian ----------------------------------------

const BODY = { tag: 'body' };
const ROOT = { tag: 'html' };

function setActive(el: unknown): void {
	(globalThis as { document?: unknown }).document = {
		activeElement: el,
		body: BODY,
		documentElement: ROOT,
		querySelector: () => null,
	};
}

interface FakeNode {
	id: string;
	file?: unknown;
	nodeEl: { classList: { contains: (c: string) => boolean } };
	subpath?: string;
}

function makeNode(id: string, file?: unknown, selected = false): FakeNode {
	return {
		id,
		file,
		subpath: '',
		nodeEl: { classList: { contains: (cls: string) => selected && cls === 'is-selected' } },
	};
}

function makeFile(path: string) {
	const name = path.split('/').pop() as string;
	const dot = name.lastIndexOf('.');
	const extension = dot === -1 ? '' : name.slice(dot + 1);
	const basename = dot === -1 ? name : name.slice(0, dot);
	return { path, name, extension, basename };
}

interface FakeCanvas {
	selection: Set<FakeNode>;
	nodes?: { forEach(cb: (n: FakeNode) => void): void };
}

function makeCanvas(nodes: FakeNode[], selection: FakeNode[] | null): FakeCanvas {
	return {
		selection: new Set(selection ?? nodes.filter((n) => n.nodeEl.classList.contains('is-selected'))),
		...(selection === null ? { nodes: { forEach: (cb) => nodes.forEach(cb) } } : {}),
	} as FakeCanvas;
}

function makeApp(options: {
	canvas?: FakeCanvas | null;
	containerEl?: { contains(el: unknown): boolean };
	isActiveLeaf?: boolean;
}) {
	const canvas = options.canvas === undefined ? null : options.canvas;
	const containerEl = options.containerEl ?? { contains: () => false };
	const view = canvas
		? { containerEl, canvas, file: null, getViewType: () => 'canvas' }
		: { containerEl, getViewType: () => 'markdown' };

	return {
		workspace: {
			getLeavesOfType: (type: string) => (type === 'canvas' ? [{ view }] : []),
			getMostRecentLeaf: () => (options.isActiveLeaf === false ? null : { view }),
			activeLeaf: null,
		},
		vault: { getAbstractFileByPath: () => null },
		viewRegistry: { getTypeByExtension: () => null },
	};
}

beforeEach(() => setActive(null));

// --- tests -------------------------------------------------------------------

test('selectedNodes reads the internal selection Set', () => {
	const img = makeNode('a', makeFile('pics/a.png'), true);
	const canvas = makeCanvas([img], [img]);
	assert.equal(selectedNodes(canvas as never).length, 1);
});

test('selectedNodes falls back to the is-selected DOM class', () => {
	const img = makeNode('a', makeFile('pics/a.png'), true);
	const other = makeNode('b', makeFile('pics/b.png'), false);
	const canvas = makeCanvas([img, other], null);
	const selected = selectedNodes(canvas as never);
	assert.equal(selected.length, 1);
	assert.equal(selected[0].id, 'a');
});

test('resolveTarget picks the single selected image node', () => {
	const img = makeNode('a', makeFile('pics/Snipaste_2026-12-29_18-38-57.png'), true);
	const app = makeApp({ canvas: makeCanvas([img], [img]) });

	const target = resolveTarget(app as never, { requireFocus: true, scope: 'image' });
	assert.ok(target);
	assert.equal(target.node.id, 'a');
	assert.equal(target.file.basename, 'Snipaste_2026-12-29_18-38-57');
});

test('resolveTarget ignores a selected markdown/text node', () => {
	const text = makeNode('t', undefined, true);
	const app = makeApp({ canvas: makeCanvas([text], [text]) });
	assert.equal(resolveTarget(app as never, { requireFocus: true, scope: 'image' }), null);
});

test('resolveTarget ignores non image files when scope is image', () => {
	const pdf = makeNode('p', makeFile('docs/manual.pdf'), true);
	const app = makeApp({ canvas: makeCanvas([pdf], [pdf]) });
	assert.equal(resolveTarget(app as never, { requireFocus: true, scope: 'image' }), null);
	// …but accepts them when the user opts into "any file".
	const loose = resolveTarget(app as never, { requireFocus: true, scope: 'any-file' });
	assert.ok(loose);
});

test('resolveTarget ignores multi selections', () => {
	const a = makeNode('a', makeFile('a.png'), true);
	const b = makeNode('b', makeFile('b.png'), true);
	const app = makeApp({ canvas: makeCanvas([a, b], [a, b]) });
	assert.equal(resolveTarget(app as never, { requireFocus: true, scope: 'image' }), null);
});

test('resolveTarget ignores an empty selection', () => {
	const a = makeNode('a', makeFile('a.png'), false);
	const app = makeApp({ canvas: makeCanvas([a], []) });
	assert.equal(resolveTarget(app as never, { requireFocus: true, scope: 'image' }), null);
});

test('resolveTarget returns null when no canvas view is active', () => {
	const app = makeApp({ canvas: null });
	assert.equal(resolveTarget(app as never, { requireFocus: false, scope: 'image' }), null);
});

test('focus inside the canvas is required when requireFocus is on', () => {
	const img = makeNode('a', makeFile('a.png'), true);
	const sidebar = { tag: 'file-explorer-item' };
	const app = makeApp({
		canvas: makeCanvas([img], [img]),
		containerEl: { contains: (el) => el === img.nodeEl },
	});

	setActive(sidebar); // focus in the file explorer -> F2 must stay stock
	assert.equal(resolveTarget(app as never, { requireFocus: true, scope: 'image' }), null);
	// the command palette path (requireFocus false) still works
	assert.ok(resolveTarget(app as never, { requireFocus: false, scope: 'image' }));

	setActive(img.nodeEl); // focus on the selected canvas node
	assert.ok(resolveTarget(app as never, { requireFocus: true, scope: 'image' }));
});

test('focus on <body> is treated as neutral', () => {
	const img = makeNode('a', makeFile('a.png'), true);
	const app = makeApp({ canvas: makeCanvas([img], [img]) });
	setActive(BODY);
	assert.ok(resolveTarget(app as never, { requireFocus: true, scope: 'image' }));
});

test('findCanvasView prefers the view containing the focused element', () => {
	const inside = { tag: 'canvas-node' };
	const containerEl = { contains: (el: unknown) => el === inside };
	const img = makeNode('a', makeFile('a.png'), true);
	const app = makeApp({ canvas: makeCanvas([img], [img]), containerEl });
	setActive(inside);

	const view = findCanvasView(app as never);
	assert.ok(view);
	assert.equal(view?.canvas, app.workspace.getLeavesOfType('canvas')[0].view.canvas);
});

test('canRenameFile trusts the ext list and the view registry', () => {
	const app = { viewRegistry: { getTypeByExtension: (ext: string) => (ext === 'heic' ? 'image' : null) } };
	assert.equal(canRenameFile(app as never, { extension: 'png' }, 'image'), true);
	assert.equal(canRenameFile(app as never, { extension: 'avif' }, 'image'), true);
	assert.equal(canRenameFile(app as never, { extension: 'pdf' }, 'image'), false);
	assert.equal(canRenameFile(app as never, { extension: 'pdf' }, 'any-file'), true);

	const throwing = {
		viewRegistry: {
			getTypeByExtension: () => {
				throw new Error('boom');
			},
		},
	};
	assert.equal(canRenameFile(throwing as never, { extension: 'pdf' }, 'image'), false);
});

test('isRenameKey only accepts bare F2 presses', () => {
	assert.equal(isRenameKey({ key: 'F2' }), true);
	assert.equal(isRenameKey({ key: 'F3' }), false);
	assert.equal(isRenameKey({ key: 'F2', ctrlKey: true }), false);
	assert.equal(isRenameKey({ key: 'F2', metaKey: true }), false);
	assert.equal(isRenameKey({ key: 'F2', altKey: true }), false);
	assert.equal(isRenameKey({ key: 'F2', shiftKey: true }), false);
	assert.equal(isRenameKey({ key: 'F2', repeat: true }), false);
	assert.equal(isRenameKey({ key: 'F2', isComposing: true }), false);
});


test('findNameConflict detects a case-insensitive collision', () => {
	const vault = {
		getAbstractFileByPath: () => null,
		getAllLoadedFiles: () => [{ path: 'pics/Diagram.PNG' }, { path: 'pics/other.png' }],
	};
	const self = { path: 'pics/old.png' };
	assert.equal(findNameConflict(vault, 'pics/diagram.png', self)?.path, 'pics/Diagram.PNG');
});

test('findNameConflict allows renaming a file to a different case of itself', () => {
	const vault = {
		getAbstractFileByPath: () => null,
		getAllLoadedFiles: () => [{ path: 'pics/old.png' }],
	};
	assert.equal(findNameConflict(vault, 'pics/OLD.png', { path: 'pics/old.png' }), null);
});

test('findNameConflict reports an exact match from the index', () => {
	const vault = {
		getAbstractFileByPath: (p: string) => (p === 'pics/a.png' ? { path: 'pics/a.png' } : null),
		getAllLoadedFiles: () => [],
	};
	assert.equal(findNameConflict(vault, 'pics/a.png', { path: 'pics/old.png' })?.path, 'pics/a.png');
	assert.equal(findNameConflict(vault, 'pics/free.png', { path: 'pics/old.png' }), null);
});
