import assert from "node:assert/strict";
import { test } from "node:test";
import {
	loadDraft,
	loadFavorites,
	loadVersions,
	removeVersion,
	restoreVersion,
	saveDraft,
	saveFavorite,
	saveFavorites,
	saveVersion,
	setDraftAside,
} from "../src/components/studio/storage";
import { DEFAULT_DOCUMENT, validateDocument } from "../src/lib/gradients/index";

test("drafts and favorites round trip without losing editable scene data", () => {
	const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
	const values = new Map<string, string>();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			localStorage: {
				getItem: (key: string) => values.get(key) ?? null,
				setItem: (key: string, value: string) => values.set(key, value),
			},
		},
	});
	try {
		assert.equal(
			saveDraft({ document: DEFAULT_DOCUMENT, presetId: "cobalt-veil" }),
			true,
		);
		assert.deepEqual(validateDocument(loadDraft()?.document), DEFAULT_DOCUMENT);
		assert.equal(loadDraft()?.presetId, "cobalt-veil");
		assert.equal(saveFavorites(["afterglow", "borealis"]), true);
		assert.deepEqual(loadFavorites(), ["afterglow", "borealis"]);
		values.set("gradient-paradise:draft:v1", "old layered draft");
		assert.deepEqual(validateDocument(loadDraft()?.document), DEFAULT_DOCUMENT);
		assert.equal(values.get("gradient-paradise:draft:v1"), "old layered draft");
		values.set("gradient-paradise:draft:v2", "broken json");
		assert.equal(loadDraft(), null);
		values.set("gradient-paradise:favorites:v1", '[null,42,"afterglow"]');
		assert.deepEqual(loadFavorites(), ["afterglow"]);
	} finally {
		if (previous) Object.defineProperty(globalThis, "window", previous);
		else Reflect.deleteProperty(globalThis, "window");
	}
});

test("blocked or full browser storage fails gracefully", () => {
	const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			get localStorage() {
				throw new Error("Storage denied");
			},
		},
	});
	try {
		assert.equal(loadDraft(), null);
		assert.deepEqual(loadFavorites(), []);
		assert.equal(
			saveDraft({ document: DEFAULT_DOCUMENT, presetId: null }),
			false,
		);
		assert.equal(saveFavorites(["afterglow"]), false);
	} finally {
		if (previous) Object.defineProperty(globalThis, "window", previous);
		else Reflect.deleteProperty(globalThis, "window");
	}
});

/** Runs with an in-memory localStorage, returning whatever it now holds. */
function withStorage(run: (values: Map<string, string>) => void) {
	const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
	const values = new Map<string, string>();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			localStorage: {
				get length() {
					return values.size;
				},
				key: (index: number) => [...values.keys()][index] ?? null,
				getItem: (key: string) => values.get(key) ?? null,
				setItem: (key: string, value: string) => values.set(key, value),
				removeItem: (key: string) => values.delete(key),
			},
		},
	});
	try {
		run(values);
	} finally {
		if (previous) Object.defineProperty(globalThis, "window", previous);
		else Reflect.deleteProperty(globalThis, "window");
	}
}

test("a favorite is added to the saved list, not to an older copy of it", () => {
	withStorage((values) => {
		saveFavorites(["afterglow"]);
		// Another tab adds one, and a newer version of the app adds one unknown here.
		saveFavorites(["afterglow", "far-side", "from-the-future"]);
		assert.deepEqual(saveFavorite("paper-moon", true), [
			"afterglow",
			"far-side",
			"from-the-future",
			"paper-moon",
		]);
		assert.deepEqual(saveFavorite("afterglow", false), [
			"far-side",
			"from-the-future",
			"paper-moon",
		]);
		assert.equal(saveFavorite("paper-moon", true)?.length, 3);
		assert.deepEqual(loadFavorites(), [
			"far-side",
			"from-the-future",
			"paper-moon",
		]);
		assert.equal(values.size, 1);
	});
});

test("a deleted version comes back with its id, date and picture", () => {
	withStorage(() => {
		const saved = saveVersion({ document: DEFAULT_DOCUMENT, presetId: null });
		assert.ok(saved);
		const [before] = loadVersions();
		assert.ok(before);
		assert.equal(removeVersion(before.id), true);
		assert.deepEqual(loadVersions(), []);
		assert.equal(restoreVersion(before), true);
		assert.deepEqual(loadVersions(), [before]);
	});
});

test("setting a draft aside clears it only once it is kept in My gradients", () => {
	withStorage((values) => {
		saveDraft({ document: DEFAULT_DOCUMENT, presetId: null });
		assert.equal(setDraftAside(), true);
		assert.equal(loadDraft(), null);
		assert.equal(loadVersions().length, 1);
		assert.deepEqual(
			validateDocument(loadVersions()[0].document),
			DEFAULT_DOCUMENT,
		);
		assert.equal(values.has("gradient-paradise:draft:v2"), false);
	});
});
