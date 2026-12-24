import { findColors } from "../../lib/gradients/brand";
import { validateDocument } from "../../lib/gradients/model";
import type { GradientDocument } from "../../lib/gradients/types";

// Historical keys intentionally retained to preserve existing drafts and favorites.
// v1 drafts (layered scenes) stay untouched under their old key.
const DRAFT_KEY = "gradient-paradise:draft:v2";
const FAVORITES_KEY = "gradient-paradise:favorites:v1";
const SHORTCUTS_KEY = "gradient-paradise:single-keys:v1";
const BRAND_KEY = "gradient-paradise:brand:v1";
const VERSION_PREFIX = "gradient-paradise:version:v1:";

function read(key: string): unknown {
	try {
		const raw = window.localStorage.getItem(key);
		return raw ? JSON.parse(raw) : null;
	} catch {
		return null;
	}
}

function write(key: string, value: unknown): boolean {
	try {
		window.localStorage.setItem(key, JSON.stringify(value));
		return true;
	} catch {
		return false;
	}
}

export interface StoredDraft {
	document: unknown;
	presetId: string | null;
	revision?: string;
}

export function loadDraft(): StoredDraft | null {
	const value = read(DRAFT_KEY);
	if (!value || typeof value !== "object" || !("document" in value)) {
		return null;
	}
	const { document, presetId, revision } = value as StoredDraft;
	return {
		document,
		presetId: typeof presetId === "string" ? presetId : null,
		...(typeof revision === "string" ? { revision } : {}),
	};
}

export function saveDraft(draft: StoredDraft): boolean {
	return write(DRAFT_KEY, draft);
}

/** Moves the current draft into the list of versions, so the studio opens clean. */
export function setDraftAside(): boolean {
	const draft = loadDraft();
	const document = draft ? validateDocument(draft.document) : null;
	// Autosaved drafts already have a version, which shows once they are not current.
	if (
		draft &&
		document &&
		!(draft.revision && read(VERSION_PREFIX + draft.revision)) &&
		!saveVersion({ document, presetId: draft.presetId }, true)
	)
		return false;
	try {
		window.localStorage.removeItem(DRAFT_KEY);
		return true;
	} catch {
		return false;
	}
}

export interface Snapshot {
	document: GradientDocument;
	presetId: string | null;
}

export interface GradientVersion extends Snapshot {
	id: string;
	savedAt: number;
	recovered: boolean;
}

// One key per snapshot avoids read/modify/write races on a shared project list.
export function saveVersion(snapshot: Snapshot, recovered = false) {
	const version: GradientVersion = {
		...snapshot,
		id: crypto.getRandomValues(new Uint32Array(3)).join("."),
		savedAt: Date.now(),
		recovered,
	};
	return write(VERSION_PREFIX + version.id, version) ? version : null;
}

/** Returns false if the browser refused, in which case the copy remains. */
export function removeVersion(id: string): boolean {
	try {
		window.localStorage.removeItem(VERSION_PREFIX + id);
		return true;
	} catch {
		return false;
	}
}

/** Puts back a version removed a moment ago, under its original id and date. */
export function restoreVersion(version: GradientVersion): boolean {
	return write(VERSION_PREFIX + version.id, version);
}

export function loadVersions(): GradientVersion[] {
	const activeId = loadDraft()?.revision;
	const versions: GradientVersion[] = [];
	try {
		const storage = window.localStorage;
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (!key?.startsWith(VERSION_PREFIX)) continue;
			const id = key.slice(VERSION_PREFIX.length);
			if (id === activeId) continue;
			const value = read(key) as Partial<GradientVersion> | null;
			if (value?.id !== id || !Number.isFinite(value.savedAt)) continue;
			const document = validateDocument(value.document);
			if (!document) continue;
			versions.push({
				id,
				document,
				presetId: typeof value.presetId === "string" ? value.presetId : null,
				savedAt: Number(value.savedAt),
				recovered: value.recovered === true,
			});
		}
	} catch {
		// Storage may be disabled or become inaccessible after opening the app.
	}
	return versions.sort((a, b) => b.savedAt - a.savedAt);
}

const artworkKey = (doc: GradientDocument) => {
	const valid = validateDocument(doc);
	return JSON.stringify(
		valid && {
			...valid,
			aspectRatio: null,
			field: valid.field && { ...valid.field, phase: 0 },
		},
	);
};

/** Ignores the animation frame and crop, which change without an edit. */
export const sameArtwork = (a: GradientDocument, b: GradientDocument) =>
	artworkKey(a) === artworkKey(b);

/**
 * Keep unsaved edits in My gradients before another document takes their
 * place. `opened` is the artwork as it was before the edits, if known.
 */
export function stashEdits(current: Snapshot, opened: GradientDocument | null) {
	const same = (other: GradientDocument) =>
		sameArtwork(current.document, other);
	if (
		(opened && same(opened)) ||
		loadVersions().some(({ document }) => same(document))
	)
		return "unchanged";
	return saveVersion(current, true) ? "kept" : "failed";
}

/**
 * Each tab retains the revision it actually opened or wrote. Journal a new
 * snapshot before publishing it so even two simultaneous writers retain both
 * edits. Only the latest draft is hidden from the project list. A superseded
 * revision is safe to remove only if it was our own baseline.
 */
export function createDraftWriter(initial: Snapshot) {
	// A different tab can save between React loading the document and
	// installing this writer. Treat that revision as a concurrent edit.
	const opened = loadDraft();
	let baseline =
		opened &&
		JSON.stringify(validateDocument(opened.document)) ===
			JSON.stringify(initial.document)
			? JSON.stringify(opened)
			: null;
	let saved = JSON.stringify(initial);

	return (next: Snapshot) => {
		const contents = JSON.stringify(next);
		if (contents === saved) return "unchanged";
		const previous = loadDraft();
		const conflict = previous && JSON.stringify(previous) !== baseline;
		const revision = saveVersion(next, true);
		if (!revision) return "failed";
		// Earlier versions stored only the primary draft.
		let backup: GradientVersion | null = null;
		if (conflict && !previous.revision) {
			const document = validateDocument(previous.document);
			if (document) {
				backup = saveVersion({ document, presetId: previous.presetId }, true);
				if (!backup) {
					removeVersion(revision.id);
					return "failed";
				}
			}
		}
		const draft = { ...next, revision: revision.id };
		if (!saveDraft(draft)) {
			removeVersion(revision.id);
			if (backup) removeVersion(backup.id);
			return "failed";
		}
		if (previous?.revision && !conflict) removeVersion(previous.revision);
		saved = contents;
		baseline = JSON.stringify(draft);
		return conflict ? "conflict" : "saved";
	};
}

export function loadFavorites(): string[] {
	const value = read(FAVORITES_KEY);
	return Array.isArray(value)
		? value.filter((id): id is string => typeof id === "string")
		: [];
}

export function saveFavorites(ids: string[]): boolean {
	return write(FAVORITES_KEY, ids);
}

/** Changes one favorite in the saved list as it stands now. Another tab may have
 * added to it since this one loaded, so never write back a list from memory. */
export function saveFavorite(id: string, favorite: boolean): string[] | null {
	const others = loadFavorites().filter((item) => item !== id);
	const next = favorite ? [...others, id] : others;
	return saveFavorites(next) ? next : null;
}

/** Reports favorites changed by other tabs. */
export function watchFavorites(onChange: (ids: string[]) => void) {
	const listen = (event: StorageEvent) => {
		// The key is null when all storage was cleared.
		if (event.key === FAVORITES_KEY || event.key === null)
			onChange(loadFavorites());
	};
	window.addEventListener("storage", listen);
	return () => window.removeEventListener("storage", listen);
}

export const loadSingleKeys = () => read(SHORTCUTS_KEY) !== false;
export const saveSingleKeys = (enabled: boolean) =>
	write(SHORTCUTS_KEY, enabled);

export function loadBrand(): string[] {
	const value = read(BRAND_KEY);
	return typeof value === "string" ? findColors(value) : [];
}

export const saveBrand = (colors: string[]) =>
	write(BRAND_KEY, colors.join(" "));
