/**
 * Pure filename logic: recognising Snipaste / Obsidian paste names, suggesting a
 * cleaner name and validating user input. No Obsidian imports on purpose so it
 * can be unit-tested with plain `node --test`.
 */

export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
	'png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'svg',
	'avif', 'apng', 'ico', 'tif', 'tiff', 'heic', 'heif',
]);

export type NameKind = 'snipaste' | 'pasted-image' | 'capture' | 'timestamp' | 'other';

export interface DateParts {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
}

export interface ParsedImageName {
	kind: NameKind;
	parts: DateParts | null;
	/** Cleaned-up proposal, e.g. `2026-12-29_18-38-57`. Falls back to the basename. */
	suggestion: string;
}

const SNIPASTE_RE =
	/^Snipaste[\s_-]+(\d{4})-(\d{1,2})-(\d{1,2})[\s_-]+(\d{1,2})[-.:_](\d{2})[-.:_](\d{2})(?:[\s_-]+\d+)?$/i;
const PASTED_IMAGE_RE = /^Pasted image[\s_-]?(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/i;
const COMPACT_TS_RE = /^(\d{4})(\d{2})(\d{2})[\s_-]?(\d{2})(\d{2})(\d{2})$/;
const DASHED_TS_RE =
	/^(\d{4})[-_.](\d{1,2})[-_.](\d{1,2})[\s_-]+(\d{1,2})[-.:_](\d{2})[-.:_](\d{2})$/;

/**
 * Screenshot / messenger prefixes from every platform we care about:
 * Windows Snipping Tool (`屏幕截图 2026-12-29 183857`), WeChat (`微信图片_2026…`),
 * QQ, macOS (`Screenshot 2026-12-29 at 18.38.57` is NOT handled — see below),
 * Android/browser downloads (`Screenshot_2026-01-01-18-38-57`), cameras (`IMG_…`).
 * Only these known prefixes are stripped, so a meaningful name like
 * `项目A_20261229183857` is left alone.
 */
const CAPTURE_PREFIX =
	'(?:Pasted image|Snipaste|Screenshot|Screen Shot|ScreenShot|Snipping Tool|剪取工具|截图工具|屏幕截图|屏幕快照|截屏|截图|微信图片|微信截图|QQ图片|QQ截图|WeChat|Photo|IMG)';
const PREFIXED_COMPACT_RE = new RegExp(
	`^${CAPTURE_PREFIX}[\\s_-]*(\\d{4})(\\d{2})(\\d{2})[\\s_-]?(\\d{2})(\\d{2})(\\d{2})(?:[\\s_-]+\\d+)?$`,
	'i',
);
const PREFIXED_DATE_TIME_RE = new RegExp(
	`^${CAPTURE_PREFIX}[\\s_-]*(\\d{4})[-_.](\\d{1,2})[-_.](\\d{1,2})[\\s_-]+(\\d{1,2})[-.:_](\\d{2})[-.:_](\\d{2})(?:[\\s_-]+\\d+)?$`,
	'i',
);
const PREFIXED_DATE_HHMMSS_RE = new RegExp(
	`^${CAPTURE_PREFIX}[\\s_-]*(\\d{4})[-_.](\\d{1,2})[-_.](\\d{1,2})[\\s_-]+(\\d{4,6})(?:[\\s_-]+\\d+)?$`,
	'i',
);

const INVALID_CHARS_RE = /[\\/:*?"<>|]/;
/** These break Obsidian wikilinks, so we refuse them in a file that gets linked. */
const LINK_BREAKING_CHARS_RE = /[#^]/;
const RESERVED_WINDOWS_NAMES_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_NAME_BYTES = 255;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function toParts(m: RegExpMatchArray): DateParts | null {
	const [year, month, day, hour, minute, second] = m.slice(1, 7).map((v) => Number.parseInt(v, 10));
	const parts: DateParts = { year, month, day, hour, minute, second };
	const valid =
		parts.year >= 1970 && parts.year <= 2999 &&
		parts.month >= 1 && parts.month <= 12 &&
		parts.day >= 1 && parts.day <= 31 &&
		parts.hour <= 23 && parts.minute <= 59 && parts.second <= 59;
	return valid ? parts : null;
}

/** `2026-12-29_18-38-57` — sorts chronologically and is safe on every filesystem. */
export function formatParts(parts: DateParts): string {
	return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}_${pad2(parts.hour)}-${pad2(parts.minute)}-${pad2(parts.second)}`;
}

export function parseImageName(basename: string): ParsedImageName {
	const name = basename.normalize('NFC').trim();

	const snipaste = name.match(SNIPASTE_RE);
	if (snipaste) {
		const parts = toParts(snipaste);
		if (parts) return { kind: 'snipaste', parts, suggestion: formatParts(parts) };
	}

	const pasted = name.match(PASTED_IMAGE_RE);
	if (pasted) {
		const parts = toParts(pasted);
		if (parts) return { kind: 'pasted-image', parts, suggestion: formatParts(parts) };
	}

	const compact = name.match(COMPACT_TS_RE);
	if (compact) {
		const parts = toParts(compact);
		if (parts) return { kind: 'timestamp', parts, suggestion: formatParts(parts) };
	}

	const dashed = name.match(DASHED_TS_RE);
	if (dashed) {
		const parts = toParts(dashed);
		if (parts) return { kind: 'timestamp', parts, suggestion: formatParts(parts) };
	}

	const prefixedCompact = name.match(PREFIXED_COMPACT_RE);
	if (prefixedCompact) {
		const parts = toParts(prefixedCompact);
		if (parts) return { kind: 'capture', parts, suggestion: formatParts(parts) };
	}

	const prefixedDateTime = name.match(PREFIXED_DATE_TIME_RE);
	if (prefixedDateTime) {
		const parts = toParts(prefixedDateTime);
		if (parts) return { kind: 'capture', parts, suggestion: formatParts(parts) };
	}

	// Windows Snipping Tool: "屏幕截图 2026-12-29 183857" (time without separators).
	const prefixedDateHHmmss = name.match(PREFIXED_DATE_HHMMSS_RE);
	if (prefixedDateHHmmss) {
		const raw = prefixedDateHHmmss[4];
		const time = raw.length === 6 ? raw : `${raw}00`.slice(0, 6);
		const parts = toParts([
			prefixedDateHHmmss[0],
			prefixedDateHHmmss[1],
			prefixedDateHHmmss[2],
			prefixedDateHHmmss[3],
			time.slice(0, 2),
			time.slice(2, 4),
			time.slice(4, 6),
		]);
		if (parts) return { kind: 'capture', parts, suggestion: formatParts(parts) };
	}

	return { kind: 'other', parts: null, suggestion: name };
}

export interface BuiltFileName {
	ok: true;
	/** basename without extension */
	basename: string;
	/** basename + original extension */
	name: string;
}

export interface BuildFailure {
	ok: false;
	error: string;
}

/**
 * Turn whatever the user typed into a safe file name using the file's original
 * extension. A trailing extension typed (or pasted) by the user is stripped so
 * typing `foo.png` never yields `foo.png.png`.
 */
export function buildFileName(input: string, extension: string): BuiltFileName | BuildFailure {
	const ext = extension.replace(/^\.+/, '');
	let base = (input ?? '').normalize('NFC').trim();

	const extSuffix = new RegExp(`\\.${escapeRegExp(ext)}$`, 'i');
	if (ext && extSuffix.test(base)) base = base.replace(extSuffix, '');

	// Windows and macOS both choke on trailing dots/spaces.
	base = base.replace(/[.\s]+$/g, '').replace(/^\s+/g, '');

	if (!base) return { ok: false, error: '名称不能为空' };

	const badChar = base.match(INVALID_CHARS_RE);
	if (badChar) return { ok: false, error: `名称中不能包含 ${badChar[0]} 等字符（\\ / : * ? " < > |）` };

	if (hasControlCharacters(base)) return { ok: false, error: '名称中包含不可见的控制字符' };

	const linkChar = base.match(LINK_BREAKING_CHARS_RE);
	if (linkChar) return { ok: false, error: `名称中不能包含 ${linkChar[0]}（会导致 wiki 链接解析失败）` };

	// Windows also reserves `CON.anything` — check the part before the first dot.
	const device = base.split('.')[0];
	if (RESERVED_WINDOWS_NAMES_RE.test(device)) {
		return { ok: false, error: `${device} 是 Windows 系统保留名称` };
	}

	const name = ext ? `${base}.${ext}` : base;
	if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) {
		return { ok: false, error: '名称过长（超过 255 字节）' };
	}

	return { ok: true, basename: base, name };
}

/** Control characters have no place in a file name (and a regex would trip no-control-regex). */
function hasControlCharacters(value: string): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

export function parentFolderOf(path: string): string {
	const i = path.lastIndexOf('/');
	return i === -1 ? '' : path.slice(0, i);
}

/** True on Windows — used only for platform specific limits. */
export function isWindowsPlatform(): boolean {
	if (typeof navigator === 'undefined') return false;
	const platform = (navigator as { platform?: string }).platform ?? '';
	const agent = (navigator as { userAgent?: string }).userAgent ?? '';
	return /win/i.test(platform) || /windows/i.test(agent);
}

/**
 * Windows still caps most paths at 260 characters unless long paths are enabled,
 * so refuse names that would push the vault-relative path over a safe margin.
 */
export function exceedsPathLimit(path: string, windows = isWindowsPlatform()): boolean {
	return windows && path.length > 240;
}

export function isImageExtension(extension: string): boolean {
	return IMAGE_EXTENSIONS.has(extension.replace(/^\.+/, '').toLowerCase());
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
