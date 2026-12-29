import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	buildFileName,
	exceedsPathLimit,
	formatParts,
	isImageExtension,
	parentFolderOf,
	parseImageName,
} from '../src/naming.ts';

test('recognises Snipaste names', () => {
	const parsed = parseImageName('Snipaste_2026-12-29_18-38-57');
	assert.equal(parsed.kind, 'snipaste');
	assert.equal(parsed.suggestion, '2026-12-29_18-38-57');
	assert.equal(parsed.parts?.year, 2026);
	assert.equal(parsed.parts?.hour, 18);
});

test('recognises Snipaste names with an extra counter suffix', () => {
	const parsed = parseImageName('Snipaste_2026-1-5_9-07-03_2');
	assert.equal(parsed.kind, 'snipaste');
	assert.equal(parsed.suggestion, '2026-01-05_09-07-03');
});

test('recognises Obsidian pasted image names', () => {
	const parsed = parseImageName('Pasted image 20261229183857');
	assert.equal(parsed.kind, 'pasted-image');
	assert.equal(parsed.suggestion, '2026-12-29_18-38-57');
});

test('recognises bare compact and dashed timestamps', () => {
	assert.equal(parseImageName('20261229183857').kind, 'timestamp');
	assert.equal(parseImageName('20261229183857').suggestion, '2026-12-29_18-38-57');
	assert.equal(parseImageName('2026-12-29_18-38-57').kind, 'timestamp');
});

test('recognises screenshot tool and messenger names', () => {
	// Windows Snipping Tool
	const snipping = parseImageName('屏幕截图 2026-12-29 183857');
	assert.equal(snipping.kind, 'capture');
	assert.equal(snipping.suggestion, '2026-12-29_18-38-57');
	assert.equal(parseImageName('Screenshot 2026-12-29 183857').suggestion, '2026-12-29_18-38-57');
	// Windows 11 short time form: "屏幕截图 2026-12-29 1838"
	assert.equal(parseImageName('屏幕截图 2026-12-29 1838').suggestion, '2026-12-29_18-38-00');
	// WeChat / QQ
	assert.equal(parseImageName('微信图片_20261229183857').suggestion, '2026-12-29_18-38-57');
	assert.equal(parseImageName('QQ截图20261229183857').suggestion, '2026-12-29_18-38-57');
	// Android / browser downloads and cameras
	assert.equal(parseImageName('Screenshot_2026-01-01-18-38-57').suggestion, '2026-01-01_18-38-57');
	assert.equal(parseImageName('IMG_20261229_183857').suggestion, '2026-12-29_18-38-57');
});

test('a meaningful prefix is never stripped', () => {
	const parsed = parseImageName('项目A_20261229183857');
	assert.equal(parsed.kind, 'other');
	assert.equal(parsed.suggestion, '项目A_20261229183857');
});

test('leaves meaningful names alone', () => {
	const parsed = parseImageName('变压器接线图');
	assert.equal(parsed.kind, 'other');
	assert.equal(parsed.suggestion, '变压器接线图');
});

test('rejects impossible timestamps as plain names', () => {
	assert.equal(parseImageName('Pasted image 20261399999999').kind, 'other');
	assert.equal(parseImageName('Snipaste_2026-13-45_99-99-99').kind, 'other');
});

test('formatParts zero pads', () => {
	assert.equal(
		formatParts({ year: 2026, month: 1, day: 5, hour: 9, minute: 7, second: 3 }),
		'2026-01-05_09-07-03',
	);
});

test('buildFileName keeps the original extension', () => {
	const result = buildFileName('变压器接线图', 'png');
	assert.deepEqual(result, { ok: true, basename: '变压器接线图', name: '变压器接线图.png' });
});

test('buildFileName does not duplicate a typed extension', () => {
	const lower = buildFileName('foo.png', 'png');
	assert.ok(lower.ok);
	assert.equal(lower.name, 'foo.png');

	const upper = buildFileName('foo.PNG', 'png');
	assert.ok(upper.ok);
	assert.equal(upper.name, 'foo.png');

	// A different extension is kept as part of the basename, the real one is appended.
	const other = buildFileName('foo.jpg', 'png');
	assert.ok(other.ok);
	assert.equal(other.name, 'foo.jpg.png');
});

test('buildFileName trims and strips trailing dots', () => {
	const result = buildFileName('  foo.  ', 'png');
	assert.ok(result.ok);
	assert.equal(result.name, 'foo.png');
});

test('buildFileName rejects empty input', () => {
	assert.equal(buildFileName('   ', 'png').ok, false);
	assert.equal(buildFileName('', 'png').ok, false);
});

test('buildFileName rejects invalid characters', () => {
	for (const bad of ['a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b']) {
		const result = buildFileName(bad, 'png');
		assert.equal(result.ok, false, `${bad} should be rejected`);
	}
});

test('buildFileName rejects link breaking characters', () => {
	assert.equal(buildFileName('foo#bar', 'png').ok, false);
	assert.equal(buildFileName('foo^bar', 'png').ok, false);
});

test('buildFileName rejects windows reserved names', () => {
	assert.equal(buildFileName('CON', 'png').ok, false);
	assert.equal(buildFileName('com1', 'png').ok, false);
	// Windows reserves the device name even with a suffix: CON.foo.png is invalid.
	assert.equal(buildFileName('CON.foo', 'png').ok, false);
	assert.equal(buildFileName('nul.v2', 'png').ok, false);
	// …but only when it is the whole first segment.
	const ok = buildFileName('console', 'png');
	assert.ok(ok.ok);
	assert.equal(ok.name, 'console.png');
});

test('exceedsPathLimit only applies to windows', () => {
	const long = 'a'.repeat(241);
	assert.equal(exceedsPathLimit(long, true), true);
	assert.equal(exceedsPathLimit(long, false), false);
	assert.equal(exceedsPathLimit('pics/short.png', true), false);
});

test('buildFileName rejects an over long name', () => {
	assert.equal(buildFileName('图'.repeat(100), 'png').ok, false);
});

test('isImageExtension is case insensitive', () => {
	assert.equal(isImageExtension('PNG'), true);
	assert.equal(isImageExtension('png'), true);
	assert.equal(isImageExtension('.webp'), true);
	assert.equal(isImageExtension('pdf'), false);
});

test('parentFolderOf', () => {
	assert.equal(parentFolderOf('a/b/c.png'), 'a/b');
	assert.equal(parentFolderOf('c.png'), '');
});
