/**
 * "Should the F2 key rename an image right now?" — the routing logic, kept free
 * of Obsidian runtime imports so it can be unit tested.
 */

import type { TFile } from 'obsidian';

import {
	asTFile,
	findCanvasView,
	getCanvas,
	isFocusInCanvasView,
	selectedNodes,
	type CanvasAppLike,
	type CanvasLike,
	type CanvasNodeLike,
} from './canvas-bridge.ts';
import { isImageExtension } from './naming.ts';
import type { RenameScope } from './settings.ts';

export interface RenameTarget {
	canvas: CanvasLike;
	node: CanvasNodeLike;
	/** the image (or, with scope `any-file`, any file) the node points at */
	file: TFile;
}

export interface TargetOptions {
	/** When true the keyboard focus has to be inside the canvas view. */
	requireFocus: boolean;
	scope: RenameScope;
	/** Window the key press came from (popout windows). Defaults to the main one. */
	win?: Window | null;
}

/** Is this something the plugin is willing to rename? */
export function canRenameFile(app: CanvasAppLike, file: { extension: string }, scope: RenameScope): boolean {
	if (scope === 'any-file') return true;
	if (isImageExtension(file.extension)) return true;
	// Unknown formats: let Obsidian's own registry decide (`app.viewRegistry`
	// is undocumented, so treat every failure as "not an image").
	try {
		return app.viewRegistry?.getTypeByExtension?.(file.extension) === 'image';
	} catch {
		return false;
	}
}

/**
 * Resolve the rename target, or `null` when F2 should be left to Obsidian.
 *
 * The rules, in order:
 *   1. a canvas view must be active (focus inside it, or the most recent leaf)
 *   2. exactly ONE node must be selected
 *   3. that node must be a file node
 *   4. the file must be renamable under the configured scope
 */
export function resolveTarget(app: CanvasAppLike, options: TargetOptions): RenameTarget | null {
	const view = findCanvasView(app, options.win);
	if (!view) return null;
	if (options.requireFocus && !isFocusInCanvasView(view, options.win)) return null;

	const canvas = getCanvas(view);
	if (!canvas) return null;

	const nodes = selectedNodes(canvas);
	if (nodes.length !== 1) return null;

	const node = nodes[0];
	const file = asTFile(node?.file);
	if (!file) return null;
	if (!canRenameFile(app, file, options.scope)) return null;

	return { canvas, node, file };
}

export interface VaultLike {
	getAbstractFileByPath?(path: string): unknown;
	getAllLoadedFiles?(): Array<{ path: string }>;
}

/**
 * Find a file that would collide with `newPath`.
 *
 * The vault index is case sensitive, but Windows and macOS filesystems are not,
 * so `Renaming to "Foo.png"` has to be checked against an existing `foo.png`
 * too. A case-only rename of the *same* file is allowed.
 */
export function findNameConflict(
	vault: VaultLike,
	newPath: string,
	self: { path: string },
): { path: string } | null {
	const exact = vault.getAbstractFileByPath?.(newPath) as { path?: string } | null | undefined;
	if (exact && exact.path && exact.path !== self.path) return exact as { path: string };

	const lower = newPath.toLowerCase();
	for (const file of vault.getAllLoadedFiles?.() ?? []) {
		if (file.path === self.path) continue;
		if (file.path.toLowerCase() === lower) return file;
	}
	return null;
}

export interface KeyEventLike {
	key: string;
	repeat?: boolean;
	isComposing?: boolean;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
}

/** Bare F2 only — no modifiers, no key repeat, no IME composition. */
export function isRenameKey(evt: KeyEventLike): boolean {
	if (evt.key !== 'F2') return false;
	if (evt.repeat || evt.isComposing) return false;
	return !evt.ctrlKey && !evt.metaKey && !evt.altKey && !evt.shiftKey;
}
