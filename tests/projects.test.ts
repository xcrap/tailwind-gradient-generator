import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
	availableName,
	groupVersions,
	parseGradient,
} from "../src/components/studio/projects";
import {
	createDraftWriter,
	loadDraft,
	loadVersions,
	type Snapshot,
	saveDraft,
	saveVersion,
} from "../src/components/studio/storage";
import {
	exportCode,
	type GradientDocument,
	PRESETS,
	validateDocument,
} from "../src/lib/gradients/index";

function storage(t: TestContext) {
	const original = Object.getOwnPropertyDescriptor(globalThis, "window");
	const entries = new Map<string, string>();
	const localStorage = {
		get length() {
			return entries.size;
		},
		key: (index: number) => Array.from(entries.keys())[index] ?? null,
		getItem: (key: string) => entries.get(key) ?? null,
		removeItem: (key: string) => entries.delete(key),
		setItem: (key: string, value: string) => {
			entries.set(key, value);
		},
	};
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: { localStorage },
	});
	t.after(() => {
		if (original) Object.defineProperty(globalThis, "window", original);
		else Reflect.deleteProperty(globalThis, "window");
	});
	return localStorage;
}

const [original, amber, rose] = PRESETS.slice(0, 3).map((preset) => ({
	// The studio validates everything it opens, which also settles key order.
	document: validateDocument(preset.document) as GradientDocument,
	presetId: preset.id,
}));

test("mounting, hiding and closing an idle tab never write, in either close order", (t) => {
	const local = storage(t);
	for (const idleFirst of [true, false]) {
		const initial = idleFirst ? original : amber;
		const next = idleFirst ? amber : rose;
		const idle = createDraftWriter(initial);
		const editor = createDraftWriter(initial);
		assert.equal(idle(initial), "unchanged");
		if (idleFirst) assert.equal(local.length, 0);
		assert.equal(editor(next), "saved");
		const closeIdle = () => assert.equal(idle(initial), "unchanged");
		const closeEditor = () => assert.equal(editor(next), "unchanged");
		if (idleFirst) {
			closeIdle();
			closeEditor();
		} else {
			closeEditor();
			closeIdle();
		}
		assert.deepEqual(loadDraft()?.document, next.document);
		assert.deepEqual(loadVersions(), []);
		// One primary draft and a single journal entry, even after further edits.
		assert.equal(local.length, 2);
	}
});

test("divergent edits survive, including a tab which already saved once", (t) => {
	storage(t);
	const a = createDraftWriter(original);
	const b = createDraftWriter(original);
	assert.equal(a(amber), "saved");
	assert.equal(b(rose), "conflict");
	assert.deepEqual(loadDraft()?.document, rose.document);
	assert.equal(loadVersions().length, 1);
	assert.equal(loadVersions()[0].recovered, true);
	assert.deepEqual(loadVersions()[0].document, amber.document);
	assert.equal(a(amber), "unchanged");
	assert.deepEqual(loadDraft()?.document, rose.document);
	assert.equal(a(original), "conflict");
	assert.deepEqual(
		new Set(loadVersions().map((v) => v.presetId)),
		new Set([rose.presetId, amber.presetId]),
	);
	assert.equal(a(rose), "saved");
	assert.equal(loadVersions().length, 2);
});

test("two tabs finishing writes together keep both snapshots", (t) => {
	const local = storage(t);
	const a = createDraftWriter(original);
	const b = createDraftWriter(original);
	const set = local.setItem;
	local.setItem = (key, value) => {
		if (key === "gradient-paradise:draft:v2") {
			local.setItem = set;
			assert.equal(b(amber), "saved");
		}
		set(key, value);
	};
	assert.equal(a(rose), "saved");
	assert.deepEqual(loadDraft()?.document, rose.document);
	assert.deepEqual(
		loadVersions().map((v) => v.document),
		[amber.document],
	);
});

test("older drafts without a revision survive conflicts and failed writes are retried", (t) => {
	const local = storage(t);
	const writer = createDraftWriter(original);
	saveDraft(amber);
	assert.equal(writer(rose), "conflict");
	assert.deepEqual(
		loadVersions().map((v) => v.document),
		[amber.document],
	);
	const set = local.setItem;
	local.setItem = (key, value) => {
		if (key === "gradient-paradise:draft:v2") throw new Error("Quota exceeded");
		set(key, value);
	};
	assert.equal(writer(original), "failed");
	assert.deepEqual(loadDraft()?.document, rose.document);
	assert.deepEqual(
		loadVersions().map((v) => v.document),
		[amber.document],
	);
	local.setItem = set;
	assert.equal(writer(original), "saved");
});

test("project names group immutable versions and duplicates keep unique bounded names", (t) => {
	storage(t);
	const name = "A".repeat(60);
	const snapshot: Snapshot = {
		...original,
		document: { ...original.document, name },
	};
	assert.ok(saveVersion(snapshot));
	snapshot.document.grain = 88;
	assert.ok(saveVersion(snapshot));
	const saved = groupVersions(loadVersions());
	assert.equal(saved.size, 1);
	assert.equal(saved.get(name)?.length, 2);
	assert.deepEqual(
		new Set(saved.get(name)?.map((v) => v.document.grain)),
		new Set([88, original.document.grain]),
	);
	const copy = availableName(name, saved);
	assert.equal(copy.length, 60);
	assert.ok(copy.endsWith(" copy"));
	assert.ok(
		saveVersion({
			...snapshot,
			document: { ...snapshot.document, name: copy },
		}),
	);
	const duplicate = availableName(name, groupVersions(loadVersions()), true);
	assert.ok(duplicate.endsWith(" copy 2"));
	assert.equal(loadDraft(), null);
});

test("exported JSON imports for every preset and legacy layers, with safe validation", () => {
	for (const { document } of PRESETS)
		assert.deepEqual(parseGradient(exportCode(document, "json")), document);
	const { field, ...legacy } = original.document;
	assert.deepEqual(parseGradient(exportCode(legacy, "json")), legacy);
	assert.equal(
		parseGradient(
			JSON.stringify({ ...original.document, field: { ...field, x: -99 } }),
		)?.field?.x,
		0,
	);
	for (const invalid of ["bad", "null", "[]", '{"version":1,"layers":[{}]}'])
		assert.equal(parseGradient(invalid), null);
	for (const invalid of [
		null,
		{},
		{ ...field, mode: "unknown" },
		{ ...field, variant: "bogus" },
		{ ...field, palette: ["#000000"] },
	])
		assert.equal(
			parseGradient(JSON.stringify({ ...original.document, field: invalid })),
			null,
		);
});

test("a save between reading the document and installing the writer also survives", (t) => {
	storage(t);
	const a = createDraftWriter(original);
	assert.equal(a(amber), "saved");
	const b = createDraftWriter(original);
	assert.equal(b(rose), "conflict");
	assert.deepEqual(
		loadVersions().map((v) => v.document),
		[amber.document],
	);
	assert.deepEqual(loadDraft()?.document, rose.document);
});

test("an unsuccessful older draft backup leaves no partial versions", (t) => {
	const local = storage(t);
	const writer = createDraftWriter(original);
	saveDraft(amber);
	const set = local.setItem;
	local.setItem = (key, value) => {
		if (local.length >= 2) throw new Error("Quota exceeded");
		set(key, value);
	};
	assert.equal(writer(rose), "failed");
	assert.deepEqual(loadDraft()?.document, amber.document);
	assert.deepEqual(loadVersions(), []);
});
