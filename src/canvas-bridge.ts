/**
 * Thin, defensive bridge to Obsidian's (undocumented) Canvas internals.
 *
 * Everything here was verified against the bundled `app.js` of Obsidian 1.16.x:
 *   - `canvasView.canvas`                 -> the Canvas instance
 *   - `canvas.selection`                  -> Set<CanvasNode> of selected nodes
 *   - `canvas.nodes`                      -> Map<id, CanvasNode>
 *   - `node.nodeEl`                       -> div.canvas-node (class `is-selected` when selected)
 *   - `node.file`                         -> TFile for "file" nodes
 *   - `node.setFilePath(tfile, subpath, force)` / `node.setData(obj)`
 *   - `canvas.getFilePathToStore(tfile)`  -> path as stored inside the .canvas JSON
 *   - `canvas.markDirty(node)` / `canvas.requestSave()`
 *
 * Every accessor tolerates a missing property so a future Obsidian release can
 * only degrade the feature, never crash the plugin.
 *
 * NOTE: this module only uses *type* imports from `obsidian`, so it can be
 * exercised from plain Node in the unit tests.
 */

import type { TFile } from 'obsidian';

export interface ElementLike {
	contains?(node: unknown): boolean;
	classList?: { contains(cls: string): boolean };
}

export interface CanvasNodeLike {
	id?: string;
	file?: TFile | null;
	filePath?: string;
	subpath?: string;
	nodeEl?: ElementLike;
	getData?(): Record<string, unknown>;
	setData?(data: Record<string, unknown>): void;
	setFilePath?(file: TFile, subpath?: string, force?: boolean): void;
}

export interface CanvasLike {
	file?: TFile | null;
	readonly?: boolean;
	nodes?: { forEach(cb: (node: CanvasNodeLike) => void): void };
	selection?: Iterable<CanvasNodeLike> | null;
	wrapperEl?: ElementLike;
	requestSave?(): void;
	markDirty?(node: CanvasNodeLike): void;
	getFilePathToStore?(file: TFile): string | null;
	resolveFilePath?(path: string): TFile | null;
	selectOnly?(node: CanvasNodeLike): void;
}

export interface CanvasViewLike {
	containerEl?: ElementLike;
	file?: TFile | null;
	canvas?: CanvasLike;
	getViewType?(): string;
}

/** The slice of `App` this plugin touches — keeps the unit tests trivial. */
export interface CanvasAppLike {
	workspace: {
		getLeavesOfType(viewType: string): Array<{ view?: unknown }>;
		getMostRecentLeaf?(): { view?: unknown } | null;
	};
	vault?: { getAbstractFileByPath?(path: string): unknown };
	viewRegistry?: { getTypeByExtension?(extension: string): string | null };
}

export function isTFile(value: unknown): value is TFile {
	const candidate = value as Partial<TFile> | null | undefined;
	return (
		!!candidate &&
		typeof candidate.path === 'string' &&
		typeof candidate.extension === 'string' &&
		typeof candidate.basename === 'string' &&
		typeof candidate.name === 'string'
	);
}

export function asTFile(value: unknown): TFile | null {
	return isTFile(value) ? value : null;
}

export function getCanvas(view: CanvasViewLike | null | undefined): CanvasLike | null {
	const canvas = view?.canvas;
	return canvas && typeof canvas === 'object' ? canvas : null;
}

/** The document of a popout window, or the main one when omitted. */
function documentOf(win?: Window | null): Document | null {
	if (win?.document) return win.document;
	return typeof document === 'undefined' ? null : document;
}

function activeElementOf(win?: Window | null): unknown {
	return documentOf(win)?.activeElement ?? null;
}

/**
 * Find the canvas view the user is currently working in. Prefers the view that
 * actually contains the focused element so pressing F2 inside the file explorer
 * (or any other sidebar) still behaves like stock Obsidian.
 */
export function findCanvasView(app: CanvasAppLike, win?: Window | null): CanvasViewLike | null {
	const leaves = app.workspace.getLeavesOfType('canvas') ?? [];
	const active = activeElementOf(win);

	for (const leaf of leaves) {
		const view = leaf?.view as CanvasViewLike | undefined;
		if (view?.containerEl?.contains?.(active) && active) return view;
	}

	// `activeLeaf` is deprecated, `getMostRecentLeaf()` covers every supported version.
	const recent = app.workspace.getMostRecentLeaf?.() ?? null;
	const view = recent?.view as CanvasViewLike | undefined;
	if (view?.getViewType?.() === 'canvas') return view;

	return null;
}

/** True when keyboard focus either sits inside the canvas or is "nowhere". */
export function isFocusInCanvasView(view: CanvasViewLike, win?: Window | null): boolean {
	const doc = documentOf(win);
	const active = doc?.activeElement ?? null;
	if (!active) return true;
	if (active === doc?.body || active === doc?.documentElement) return true;
	if (active === view.containerEl) return true;
	return view.containerEl?.contains?.(active) === true;
}

/** Selected nodes, via the internal selection Set with a DOM class fallback. */
export function selectedNodes(canvas: CanvasLike): CanvasNodeLike[] {
	const selection = canvas.selection;
	if (selection) {
		const list = Array.from(selection).filter(Boolean);
		if (list.length > 0) return list;
	}

	const fallback: CanvasNodeLike[] = [];
	canvas.nodes?.forEach((node) => {
		if (node?.nodeEl?.classList?.contains('is-selected')) fallback.push(node);
	});
	return fallback;
}
