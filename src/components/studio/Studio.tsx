import {
	Blend,
	Dices,
	Download,
	Frame,
	LayoutGrid,
	Link2,
	Maximize2,
	Minimize2,
	Pause,
	Play,
	Redo2,
	RotateCcw,
	Shuffle,
	SlidersHorizontal,
	Type,
	Undo2,
	X,
} from "lucide-react";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import {
	ASPECT_RATIOS,
	type AspectRatio,
	cloneDocument,
	createLayer,
	DEFAULT_DOCUMENT,
	type GradientDocument,
	type GradientPreset,
	isStaticFieldMode,
	type LayerType,
	PRESETS,
	randomizeDocument,
	remixDocument,
	validateDocument,
} from "@/lib/gradients";
import { brandPalette } from "@/lib/gradients/brand";
import { artworkAccent } from "./accent";
import { Canvas } from "./Canvas";
import { IconButton } from "./controls";
import { ExportDialog } from "./ExportDialog";
import { FieldCanvas } from "./FieldCanvas";
import {
	type FieldDocumentPatch,
	FieldInspector,
	type FieldPatch,
} from "./FieldInspector";
import { DEFAULT_HEADLINE, HeadlineOverlay, HeadlinePanel } from "./Headline";
import { type DocumentPatch, Inspector, type LayerPatch } from "./Inspector";
import { MyGradients } from "./MyGradients";
import { PresetLibrary } from "./PresetLibrary";
import { recolor } from "./recolor";
import { Shortcuts } from "./Shortcuts";
import { decodeShare, encodeShare } from "./share";
import {
	loadBrand,
	loadDraft,
	loadFavorites,
	loadSingleKeys,
	sameArtwork,
	saveBrand,
	saveFavorite,
	saveSingleKeys,
	stashEdits,
	watchFavorites,
} from "./storage";
import { FIELD_MODE_LABELS } from "./TypePicker";
import "./share.css";
import { useDraftAutosave } from "./useDraftAutosave";
import { type Updater, useHistory } from "./useHistory";
import "./phone.css";

type Panel = "presets" | "edit";
type EditorEntry = { doc: GradientDocument; presetId: string | null };

const MAX_PHASE = 1_000_000;

const DEFAULT_PRESET_ID =
	PRESETS.find((preset) => preset.document.name === DEFAULT_DOCUMENT.name)
		?.id ??
	PRESETS[0]?.id ??
	null;

interface Initial {
	doc: GradientDocument;
	presetId: string | null;
	restored: boolean;
	/** Whether the page opened from a link, and whether that link worked. */
	link: "none" | "invalid" | "ok";
	hasDraft: boolean;
}

function hasChanges<T extends object>(current: T, patch: Partial<T>) {
	return (Object.keys(patch) as (keyof T)[]).some((key) => {
		const before = current[key],
			after = patch[key];
		if (Array.isArray(before) && Array.isArray(after)) {
			return (
				before.length !== after.length || before.some((v, i) => v !== after[i])
			);
		}
		return !Object.is(before, after);
	});
}

function loadInitial(): Initial {
	const draft = loadDraft();
	const doc = draft ? validateDocument(draft.document) : null;
	const shared = decodeShare(window.location.hash);
	const link = shared.status;
	const hasDraft = !!doc;
	if (shared.status === "ok") {
		return {
			doc: shared.doc,
			presetId: null,
			restored: false,
			link,
			hasDraft,
		};
	}
	if (doc) {
		const presetId = PRESETS.some((p) => p.id === draft?.presetId)
			? (draft?.presetId ?? null)
			: null;
		return { doc, presetId, restored: true, link, hasDraft };
	}
	return {
		doc: cloneDocument(DEFAULT_DOCUMENT),
		presetId: DEFAULT_PRESET_ID,
		restored: false,
		link,
		hasDraft,
	};
}

const presetDocument = (id: string | null) =>
	PRESETS.find((preset) => preset.id === id)?.document ?? null;

const clearShareLink = () =>
	window.history.replaceState(
		null,
		"",
		window.location.pathname + window.location.search,
	);

function isTypingTarget(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return true;
	if (
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement
	) {
		return true;
	}
	return (
		target instanceof HTMLInputElement &&
		!["range", "radio", "checkbox", "color"].includes(target.type)
	);
}

/** Controls that the space bar already operates. */
const PRESSABLE = "button, a, summary, input[type=checkbox], input[type=color]";

const prefersReducedMotion = () =>
	typeof window !== "undefined" &&
	window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function Studio() {
	const initial = useMemo(loadInitial, []);
	const history = useHistory<EditorEntry>(() => ({
		doc: initial.doc,
		presetId: initial.presetId,
	}));
	const { doc, presetId } = history.value;
	const { set: setEntry, replace: replaceEntry, commit } = history;
	const set = useCallback(
		(update: Updater<GradientDocument>, transient = false) => {
			setEntry((current) => {
				const next =
					typeof update === "function" ? update(current.doc) : update;
				return next === current.doc ? current : { ...current, doc: next };
			}, transient);
		},
		[setEntry],
	);

	const [activeId, setActiveId] = useState<string | null>(
		initial.doc.layers[initial.doc.layers.length - 1]?.id ?? null,
	);
	const [favorites, setFavorites] = useState(loadFavorites);
	useEffect(() => watchFavorites(setFavorites), []);
	const [showText, setShowText] = useState(false);
	const [headline, setHeadline] = useState(DEFAULT_HEADLINE);
	const headlineRef = useRef<HTMLParagraphElement>(null);
	const previewControls = useRef<HTMLDivElement>(null);
	const [brand, setBrand] = useState(loadBrand);
	const branded = useMemo(
		() => (brand.length ? brandPalette(brand) : null),
		[brand],
	);
	const [locks, setLocks] = useState<boolean[]>(
		() =>
			doc.field?.palette.map((hex) => brand.includes(hex)) ??
			Array(6).fill(false),
	);
	const [focusMode, setFocusMode] = useState(false);
	const focusExit = useRef<HTMLButtonElement>(null);
	const focusOpener = useRef<HTMLElement>(null);
	const [projectsOpen, setProjectsOpen] = useState(false);
	const [framed, setFramed] = useState(false);
	const [exportDoc, setExportDoc] = useState<GradientDocument | null>(null);
	const [tab, setTab] = useState<Panel>(
		initial.doc.field && initial.link !== "ok" ? "presets" : "edit",
	);
	const [viewingShared, setViewingShared] = useState(initial.link === "ok");
	const [showNotice, setShowNotice] = useState(viewingShared);
	const [playing, setPlaying] = useState(() => !prefersReducedMotion());

	// The live phase is reported every frame by FieldCanvas; keep it out of state.
	const timeRef = useRef<number | null>(null);
	const handleTime = useCallback((phase: number) => {
		timeRef.current = phase;
	}, []);
	const playingRef = useRef(playing);
	playingRef.current = playing;

	/** Bakes the moving phase into a document so edits don't rewind motion. */
	const withLivePhase = useCallback(
		(current: GradientDocument): GradientDocument => {
			const phase = timeRef.current;
			if (!current.field || !playingRef.current || phase === null) {
				return current;
			}
			return {
				...current,
				field: { ...current.field, phase: phase % MAX_PHASE },
			};
		},
		[],
	);

	const freezePhase = useCallback(() => {
		const phase = timeRef.current;
		if (!playingRef.current || phase === null) return;
		replaceEntry((current) =>
			current.doc.field && current.doc.field.phase !== phase % MAX_PHASE
				? {
						...current,
						doc: {
							...current.doc,
							field: { ...current.doc.field, phase: phase % MAX_PHASE },
						},
					}
				: current,
		);
	}, [replaceEntry]);

	/** Steps through history without rewinding artwork that is still moving. */
	const { undo: stepBack, redo: stepForward } = history;
	const step = useCallback(
		(move: () => void) => {
			const phase = timeRef.current;
			const before = doc.field;
			move();
			if (!playingRef.current || phase === null || !before) return;
			replaceEntry((current) => {
				const field = current.doc.field;
				// A different picture keeps its own moment.
				if (field?.mode !== before.mode || field.seed !== before.seed)
					return current;
				return {
					...current,
					doc: {
						...current.doc,
						field: { ...field, phase: phase % MAX_PHASE },
					},
				};
			});
		},
		[doc.field, replaceEntry],
	);
	const undo = useCallback(() => step(stepBack), [step, stepBack]);
	const redo = useCallback(() => step(stepForward), [step, stepForward]);

	const getSnapshot = useCallback(
		() => withLivePhase(doc),
		[doc, withLivePhase],
	);
	const latest = useRef(history.value);
	latest.current = history.value;
	// The artwork as last opened. A restored draft may already contain edits.
	const opened = useRef<GradientDocument | null>(null);
	if (opened.current === null) {
		const preset = initial.restored
			? presetDocument(initial.presetId)
			: initial.doc;
		const inBrand = preset && recolor(preset, branded?.palette ?? null);
		opened.current =
			inBrand && sameArtwork(inBrand, initial.doc) ? inBrand : preset;
	}
	const openDocument = useCallback(
		(next: GradientDocument, id: string | null) => {
			const { doc: previous, presetId: previousId } = latest.current;
			const stash = stashEdits(
				{ document: withLivePhase(previous), presetId: previousId },
				opened.current,
			);
			opened.current = next;
			if (stash !== "unchanged") {
				toast(
					stash === "kept"
						? `Kept your edited “${previous.name}”`
						: `Replaced your edited “${previous.name}”`,
					{
						description:
							stash === "kept"
								? "Find it in My gradients."
								: "Browser storage is full or disabled.",
						action: { label: "Undo", onClick: undo },
					},
				);
			}
			timeRef.current = null;
			setEntry({ doc: next, presetId: id });
			setLocks(Array(6).fill(false));
			setActiveId(next.layers[next.layers.length - 1]?.id ?? null);
			setFocusMode(false);
			window.scrollTo(0, 0);
		},
		[setEntry, undo, withLivePhase],
	);

	const activeLayer =
		doc.layers.find((layer) => layer.id === activeId) ??
		doc.layers[doc.layers.length - 1] ??
		null;

	const restoredToast = useRef(initial.restored);
	useEffect(() => {
		if (restoredToast.current) {
			restoredToast.current = false;
			toast("Draft restored", {
				description: "Picked up where you left off.",
				action: {
					label: "Start fresh",
					onClick: () => {
						openDocument(cloneDocument(DEFAULT_DOCUMENT), DEFAULT_PRESET_ID);
					},
				},
			});
		}
	}, [openDocument]);

	useDraftAutosave(doc, presetId, viewingShared);

	/* ---------- Share links ---------- */

	useEffect(() => {
		if (initial.link === "invalid") {
			clearShareLink();
			toast.error("This share link is incomplete or damaged", {
				description: "Ask for a new link. Your own work is untouched.",
			});
		}
		// A link pasted into an open tab gets the same safe start as a new visit.
		const onHash = () => {
			if (decodeShare(window.location.hash).status !== "none")
				window.location.reload();
		};
		window.addEventListener("hashchange", onHash);
		return () => window.removeEventListener("hashchange", onHash);
	}, [initial]);

	// Playing, pausing or cropping is still viewing. The first edit makes it
	// the visitor's own draft, and the link no longer describes it.
	useEffect(() => {
		if (!viewingShared || sameArtwork(doc, initial.doc)) return;
		clearShareLink();
		setViewingShared(false);
		setShowNotice(false);
	}, [doc, initial, viewingShared]);

	const share = async () => {
		const fragment = encodeShare(getSnapshot());
		if (!fragment) {
			toast.error("This project is too large for a link", {
				description: "Export it as JSON to share the file.",
			});
			return;
		}
		const url = `${window.location.origin}${window.location.pathname}#${fragment}`;
		if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
			try {
				await navigator.share({ title: doc.name, url });
				return;
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError")
					return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			toast("Link copied", {
				description: "Anyone with it can open and edit their own copy.",
			});
		} catch {
			window.prompt("Copy this link", url);
		}
	};

	/* ---------- Field edits ---------- */

	const updateField = useCallback(
		(patch: FieldPatch, transient = false) => {
			set((current) => {
				if (!current.field || !hasChanges(current.field, patch)) return current;
				const live = withLivePhase(current);
				return {
					...live,
					background: patch.palette?.[0] ?? current.background,
					field: { ...(live.field ?? current.field), ...patch },
				};
			}, transient);
		},
		[set, withLivePhase],
	);

	const updateFieldDocument = useCallback(
		(patch: FieldDocumentPatch, transient = false) => {
			set(
				(current) =>
					hasChanges(current, patch)
						? { ...withLivePhase(current), ...patch }
						: current,
				transient,
			);
		},
		[set, withLivePhase],
	);

	/* ---------- Legacy layered scenes ---------- */

	const updateLayer = useCallback(
		(id: string, patch: LayerPatch, transient = false) => {
			set((current) => {
				const target = current.layers.find((layer) => layer.id === id);
				if (!target || !hasChanges(target, patch)) return current;
				return {
					...current,
					layers: current.layers.map((layer) =>
						layer === target ? { ...layer, ...patch } : layer,
					),
				};
			}, transient);
		},
		[set],
	);

	const updateDocument = useCallback(
		(patch: DocumentPatch, transient = false) => {
			set(
				(current) =>
					hasChanges(current, patch) ? { ...current, ...patch } : current,
				transient,
			);
		},
		[set],
	);

	const addLayer = (type: LayerType) => {
		if (doc.layers.length >= 24) {
			toast.info("You can use up to 24 layers per artwork.");
			return;
		}
		const layer = createLayer(type);
		set((current) => ({ ...current, layers: [...current.layers, layer] }));
		setActiveId(layer.id);
	};

	const duplicateLayer = (id: string) => {
		if (doc.layers.length >= 24) {
			toast.info("You can use up to 24 layers per artwork.");
			return;
		}
		const source = doc.layers.find((layer) => layer.id === id);
		if (!source) return;
		const copy = {
			...source,
			id: createLayer(source.type).id,
			name: `${source.name} copy`.slice(0, 40),
		};
		set((current) => {
			const index = current.layers.findIndex((layer) => layer.id === id);
			const layers = [...current.layers];
			layers.splice(index + 1, 0, copy);
			return { ...current, layers };
		});
		setActiveId(copy.id);
	};

	const removeLayer = (id: string) => {
		if (doc.layers.length <= 1) return;
		const index = doc.layers.findIndex((layer) => layer.id === id);
		set((current) => ({
			...current,
			layers: current.layers.filter((layer) => layer.id !== id),
		}));
		const fallback = doc.layers[index - 1] ?? doc.layers[index + 1];
		setActiveId(fallback?.id ?? null);
	};

	const moveLayer = (id: string, direction: 1 | -1) => {
		set((current) => {
			const index = current.layers.findIndex((layer) => layer.id === id);
			const target = index + direction;
			if (index < 0 || target < 0 || target >= current.layers.length) {
				return current;
			}
			const layers = [...current.layers];
			[layers[index], layers[target]] = [layers[target], layers[index]];
			return { ...current, layers };
		});
	};

	/* ---------- Document-wide actions ---------- */

	const applyPreset = useCallback(
		(preset: GradientPreset) => {
			openDocument(
				cloneDocument(recolor(preset.document, branded?.palette ?? null)),
				preset.id,
			);
			if (branded) setLocks(branded.locks);
		},
		[openDocument, branded],
	);

	const changeBrand = useCallback(
		(colors: string[]) => {
			setBrand(colors);
			saveBrand(colors);
			const next = colors.length ? brandPalette(colors) : null;
			setLocks(next?.locks ?? Array(6).fill(false));
			const { doc: current } = latest.current;
			if (!next || !current.field) return;
			// Trying colours on an untouched preset is browsing, not an edit.
			if (opened.current && sameArtwork(current, opened.current))
				opened.current = recolor(current, next.palette);
			updateField({ palette: next.palette });
		},
		[updateField],
	);

	const toggleFavorite = useCallback(
		(id: string) => {
			const favorite = !favorites.includes(id);
			const saved = saveFavorite(id, favorite);
			if (saved) {
				setFavorites(saved);
				return;
			}
			setFavorites((current) =>
				favorite ? [...current, id] : current.filter((item) => item !== id),
			);
			toast.error("Favorites couldn't be saved", {
				description: "They'll last until you close this tab.",
			});
		},
		[favorites],
	);

	// Clean preview hides the button that opened it. Keep the keyboard with it.
	useEffect(() => {
		if (!focusMode) return;
		focusExit.current?.focus({ preventScroll: true });
		return () => {
			requestAnimationFrame(() =>
				focusOpener.current?.focus({ preventScroll: true }),
			);
		};
	}, [focusMode]);
	// Safari doesn't focus a button when it is clicked, so remember which it was.
	const openCleanPreview = (opener: Element | null) => {
		focusOpener.current = opener instanceof HTMLElement ? opener : null;
		setFocusMode(true);
	};

	// The artwork itself is the visible feedback, so only announce the change.
	const [announcement, setAnnouncement] = useState("");
	const announce = (message: string) =>
		setAnnouncement((last) =>
			last === message ? `${message}\u00A0` : message,
		);
	const shuffle = () => {
		set(randomizeDocument(getSnapshot(), locks));
		announce("Colours shuffled");
	};
	const remix = () => {
		set(remixDocument(getSnapshot(), locks));
		announce("Artwork remixed");
	};
	const allLocked = locks.every(Boolean);

	const reset = () => {
		const preset = PRESETS.find((item) => item.id === presetId);
		const original = preset ? preset.document : DEFAULT_DOCUMENT;
		openDocument(
			cloneDocument(recolor(original, branded?.palette ?? null)),
			preset?.id ?? DEFAULT_PRESET_ID,
		);
		if (branded) setLocks(branded.locks);
		toast(`Reset to “${preset ? preset.name : DEFAULT_DOCUMENT.name}”`);
	};

	const togglePlaying = () => {
		if (playing) freezePhase();
		setPlaying((value) => !value);
	};

	const openExport = () => setExportDoc(getSnapshot());
	const closeExport = () => setExportDoc(null);

	/* ---------- Keyboard ---------- */

	const shortcuts = useRef<HTMLDialogElement>(null);
	const [singleKeys, setSingleKeys] = useState(loadSingleKeys);
	const moving = !!doc.field && !isStaticFieldMode(doc.field.mode);
	const clicked = useRef<Element | null>(null);
	const keys = useRef<(event: KeyboardEvent) => void>(() => {});
	keys.current = (event) => {
		if (event.key === "Tab") clicked.current = null;
		if (document.querySelector("dialog[open]")) return;
		if (event.key === "Escape" && focusMode) {
			setFocusMode(false);
			return;
		}
		if (isTypingTarget(event.target)) return;
		const key = event.key.toLowerCase();
		if (event.metaKey || event.ctrlKey) {
			if (key === "z" || key === "y") {
				event.preventDefault();
				if (key === "z" && !event.shiftKey) undo();
				else redo();
			}
			return;
		}
		if (event.altKey || event.repeat || !singleKeys) return;
		if (key === " ") {
			// Space still presses a control reached from the keyboard. After a
			// mouse click it plays or pauses instead of clicking again.
			const control =
				event.target instanceof HTMLElement &&
				event.target.closest<HTMLElement>(PRESSABLE);
			if (control) {
				if (control !== clicked.current) return;
				control.blur();
			}
			event.preventDefault();
			if (moving) togglePlaying();
			return;
		}
		const action = {
			s: allLocked ? undefined : shuffle,
			r: remix,
			f: () =>
				focusMode
					? setFocusMode(false)
					: openCleanPreview(document.activeElement),
			e: openExport,
			l: share,
			"?": () => shortcuts.current?.showModal(),
		}[key];
		if (!action) return;
		event.preventDefault();
		action();
	};
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => keys.current(event);
		const onPointer = (event: PointerEvent) => {
			clicked.current =
				event.target instanceof Element
					? event.target.closest(PRESSABLE)
					: null;
		};
		window.addEventListener("keydown", onKey);
		window.addEventListener("pointerdown", onPointer);
		return () => {
			window.removeEventListener("keydown", onKey);
			window.removeEventListener("pointerdown", onPointer);
		};
	}, []);

	const activePreset = PRESETS.find((item) => item.id === presetId);
	const field = doc.field;
	const overlay = (
		<>
			{!focusMode && (
				<button
					type="button"
					className="gp-expand-art"
					aria-label="Expand artwork"
					onClick={(event) => openCleanPreview(event.currentTarget)}
				/>
			)}
			{showText && (
				<HeadlineOverlay settings={headline} textRef={headlineRef} />
			)}
		</>
	);
	const updateArtwork = field ? updateFieldDocument : updateDocument;
	const palette = field?.palette;
	// On the root rather than .gp-app: the projects dialog is portaled out of it.
	useLayoutEffect(() => {
		const accent = artworkAccent(
			palette ?? doc.layers.flatMap(({ color, color2 }) => [color, color2]),
		);
		const { style } = document.documentElement;
		style.setProperty("--gp-accent", accent.base);
		style.setProperty("--gp-accent-strong", accent.strong);
		style.setProperty("--gp-accent-ink", accent.ink);
	}, [palette, doc.layers]);
	const [ratioW, ratioH] = doc.aspectRatio.split(":").map(Number);
	const subtitle = field
		? FIELD_MODE_LABELS[field.mode]
		: (activePreset?.category ?? "Layered scene");

	return (
		<div
			className="gp-app"
			data-focus={focusMode ? "" : undefined}
			data-tab={tab}
		>
			<header className="gp-toolbar">
				<div className="gp-brand">
					<Blend size={27} strokeWidth={2.2} aria-hidden="true" />
					<h1 className="gp-brand__name">Gradient Generator</h1>
				</div>
				<div className="gp-history">
					<IconButton
						label="Undo"
						shortcut="⌘Z"
						onClick={undo}
						disabled={!history.canUndo}
					>
						<Undo2 size={17} aria-hidden="true" />
					</IconButton>
					<IconButton
						label="Redo"
						shortcut="⇧⌘Z"
						onClick={redo}
						disabled={!history.canRedo}
					>
						<Redo2 size={17} aria-hidden="true" />
					</IconButton>
					<IconButton
						label={`Reset to ${activePreset?.name ?? DEFAULT_DOCUMENT.name}`}
						onClick={reset}
					>
						<RotateCcw size={16} aria-hidden="true" />
					</IconButton>
				</div>
				<div className="gp-files">
					<Shortcuts
						dialogRef={shortcuts}
						enabled={singleKeys}
						onEnabledChange={(enabled) => {
							setSingleKeys(enabled);
							saveSingleKeys(enabled);
						}}
					/>
					<MyGradients
						doc={doc}
						presetId={presetId}
						onOpen={(next, id) => {
							openDocument(next, id);
							setTab("edit");
						}}
						getSnapshot={getSnapshot}
						onOpenChange={setProjectsOpen}
					/>
					<button
						type="button"
						className="gp-button gp-share"
						aria-label="Copy link"
						title="Copy a link to this gradient (L)"
						onClick={share}
					>
						<Link2 size={16} aria-hidden="true" /> <span>Copy link</span>
					</button>
					<button
						type="button"
						className="gp-button gp-button--primary gp-toolbar__export"
						aria-label="Export"
						title="Export (E)"
						onClick={openExport}
					>
						<Download size={16} aria-hidden="true" /> Export
					</button>
				</div>
			</header>

			<aside className="gp-panel" aria-label="Gradient tools">
				<button
					type="button"
					className="gp-skip"
					onClick={() =>
						previewControls.current?.querySelector("button")?.focus()
					}
				>
					Skip to artwork controls
				</button>
				<nav className="gp-tabs" aria-label="Gradient tools">
					<button
						type="button"
						aria-controls="gp-presets"
						aria-pressed={tab === "presets"}
						onClick={() => setTab("presets")}
					>
						<LayoutGrid size={16} aria-hidden="true" /> Presets
					</button>
					<button
						type="button"
						aria-controls="gp-adjust"
						aria-pressed={tab === "edit"}
						onClick={() => setTab("edit")}
					>
						<SlidersHorizontal size={16} aria-hidden="true" /> Adjust
					</button>
				</nav>
				<div
					id="gp-presets"
					className="gp-panel__scroll"
					hidden={tab !== "presets"}
				>
					<PresetLibrary
						activePresetId={presetId}
						favorites={favorites}
						brand={brand}
						palette={branded?.palette ?? null}
						onBrandChange={changeBrand}
						onApply={applyPreset}
						onToggleFavorite={toggleFavorite}
					/>
				</div>
				<section
					id="gp-adjust"
					className="gp-panel__scroll"
					aria-label="Inspector"
					hidden={tab !== "edit"}
				>
					{showText && (
						<HeadlinePanel
							getSnapshot={getSnapshot}
							settings={headline}
							onChange={setHeadline}
							textRef={headlineRef}
							onClose={() => setShowText(false)}
						/>
					)}
					{field ? (
						<FieldInspector
							doc={doc}
							field={field}
							locks={locks}
							onLocksChange={setLocks}
							getSnapshot={getSnapshot}
							onFieldChange={updateField}
							onDocumentChange={updateFieldDocument}
							onCommit={commit}
						/>
					) : (
						<Inspector
							doc={doc}
							activeLayer={activeLayer}
							onSelect={setActiveId}
							onLayerChange={updateLayer}
							onDocumentChange={updateDocument}
							onCommit={commit}
							onAddLayer={addLayer}
							onDuplicate={duplicateLayer}
							onRemove={removeLayer}
							onMove={moveLayer}
						/>
					)}
				</section>
			</aside>
			<main
				className="gp-main"
				aria-label="Artwork"
				data-frame={framed && field ? "" : undefined}
				data-legacy={field ? undefined : ""}
				style={{ "--canvas-ratio": ratioW / ratioH } as CSSProperties}
			>
				{field ? (
					<FieldCanvas
						doc={doc}
						playing={playing && !exportDoc && !projectsOpen}
						showHandles={tab === "edit" && !focusMode && !showText}
						overlay={overlay}
						onChange={updateField}
						onCommit={commit}
						onTime={handleTime}
					/>
				) : (
					<Canvas
						doc={doc}
						activeId={activeLayer?.id ?? null}
						showHandles={tab === "edit" && !focusMode && !showText}
						overlay={overlay}
						onSelect={setActiveId}
						onLayerChange={updateLayer}
						onCommit={commit}
					/>
				)}
				{showNotice && !focusMode && (
					<section className="gp-shared" aria-label="Shared gradient">
						<p>
							<strong>Shared with you.</strong>{" "}
							{initial.hasDraft
								? "Your own draft is untouched."
								: "Edit anything to make it yours."}
						</p>
						{initial.hasDraft && (
							<button
								type="button"
								className="gp-button"
								onClick={() => {
									clearShareLink();
									window.location.reload();
								}}
							>
								Back to my draft
							</button>
						)}
						<button
							type="button"
							className="gp-icon-button"
							aria-label="Dismiss shared gradient notice"
							onClick={() => setShowNotice(false)}
						>
							<X size={15} aria-hidden="true" />
						</button>
					</section>
				)}
			</main>

			<div ref={previewControls} className="gp-dock">
				<div className="gp-artwork-info">
					{field && !isStaticFieldMode(field.mode) && (
						<IconButton
							label={playing ? "Pause motion" : "Play motion"}
							shortcut="Space"
							aria-pressed={playing}
							onClick={togglePlaying}
							className="gp-dock__play"
						>
							{playing ? (
								<Pause size={15} aria-hidden="true" fill="currentColor" />
							) : (
								<Play size={15} aria-hidden="true" fill="currentColor" />
							)}
						</IconButton>
					)}
					<p className="gp-dock__title" aria-live="polite">
						<span className="gp-dock__name">{doc.name}</span>
						<span className="gp-dock__meta">{subtitle}</span>
					</p>
				</div>
				<div className="gp-view-tools">
					<IconButton
						className="gp-view-tool"
						label="Preview headline text"
						aria-pressed={showText}
						onClick={() => {
							if (!showText) setTab("edit");
							setShowText((value) => !value);
						}}
					>
						<Type size={17} aria-hidden="true" />
						<span>Text</span>
					</IconButton>
					<div className="gp-size">
						{field && (
							<IconButton
								className="gp-view-tool"
								label={`Frame to ${doc.aspectRatio} export ratio`}
								aria-pressed={framed}
								onClick={() => setFramed((value) => !value)}
							>
								<Frame size={16} aria-hidden="true" />
								<span>Frame</span>
							</IconButton>
						)}
						<select
							className="gp-select"
							aria-label="Export aspect ratio"
							title="Export aspect ratio"
							value={doc.aspectRatio}
							onChange={(event) => {
								updateArtwork({
									aspectRatio: event.target.value as AspectRatio,
								});
								setFramed(true);
							}}
						>
							{ASPECT_RATIOS.map((ratio) => (
								<option key={ratio}>{ratio}</option>
							))}
						</select>
					</div>
					<IconButton
						label="Clean preview"
						shortcut="F"
						onClick={(event) => openCleanPreview(event.currentTarget)}
					>
						<Maximize2 size={17} aria-hidden="true" />
					</IconButton>
				</div>
				<div className="gp-spark">
					<button
						type="button"
						className="gp-button"
						aria-label="Shuffle colours"
						title="New colours, same composition (S)"
						onClick={shuffle}
						disabled={allLocked}
					>
						<Shuffle size={15} aria-hidden="true" />
						<span>Shuffle</span>
					</button>
					<button
						type="button"
						className="gp-button"
						aria-label="Remix"
						title="New colours and composition (R)"
						onClick={remix}
					>
						<Dices size={16} aria-hidden="true" />
						<span>Remix</span>
					</button>
				</div>
				<p className="sr-only" role="status">
					{announcement}
				</p>
			</div>
			{focusMode && (
				<button
					ref={focusExit}
					type="button"
					className="gp-button gp-focus-exit"
					onClick={() => setFocusMode(false)}
				>
					<Minimize2 size={15} aria-hidden="true" />
					Exit preview <kbd>Esc</kbd>
				</button>
			)}

			<ExportDialog
				open={!!exportDoc}
				doc={exportDoc ?? doc}
				headline={showText && headline.text.trim() ? headline : undefined}
				onClose={closeExport}
			/>
		</div>
	);
}
