export type PrefillMode = 'parsed' | 'original' | 'empty';
export type RenameScope = 'image' | 'any-file';

export interface CiqrSettings {
	/** What the dialog box is pre-filled with when it opens. */
	prefill: PrefillMode;
	/** Which canvas file nodes the F2 key takes over. */
	scope: RenameScope;
	/** Master switch for the F2 interception (the command stays available). */
	enableF2: boolean;
	/** Show a notice after a successful rename. */
	showNotice: boolean;
}

export const DEFAULT_SETTINGS: CiqrSettings = {
	prefill: 'parsed',
	scope: 'image',
	enableF2: true,
	showNotice: true,
};
