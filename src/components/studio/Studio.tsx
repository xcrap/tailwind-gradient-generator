import {
	Blend,
	Download,
	Frame,
	LayoutGrid,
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
} from "lucide-react";
import {
	type CSSProperties,
	type MouseEvent,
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
import {
	loadDraft,
	loadFavorites,
	saveFavorite,
	watchFavorites,
} from "./storage";
import { FIELD_MODE_LABELS } from "./TypePicker";
import { useDraftAutosave } from "./useDraftAutosave";
import { type Updater, useHistory } from "./useHistory";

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
	if (doc) {
		const presetId = PRESETS.some((p) => p.id === draft?.presetId)
			? (draft?.presetId ?? null)
			: null;
		return { doc, presetId, restored: true };
	}
	return {
		doc: cloneDocument(DEFAULT_DOCUMENT),
		presetId: DEFAULT_PRESET_ID,
		restored: false,
	};
}

function isTypingTarget(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return true;
	if (
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement
	) {
		return true;
	}
	return target instanceof HTMLInputElement && target.type !== "range";
}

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
	const [locks, setLocks] = useState<boolean[]>(() => Array(6).fill(false));
	const [focusMode, setFocusMode] = useState(false);
	const focusExit = useRef<HTMLButtonElement>(null);
	const focusOpener = useRef<HTMLButtonElement>(null);
	const [projectsOpen, setProjectsOpen] = useState(false);
	const [framed, setFramed] = useState(false);
	const [exportDoc, setExportDoc] = useState<GradientDocument | null>(null);
	const [tab, setTab] = useState<Panel>(initial.doc.field ? "presets" : "edit");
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
	const openDocument = useCallback(
		(next: GradientDocument, id: string | null) => {
			timeRef.current = null;
			setEntry({ doc: next, presetId: id });
			setLocks(Array(6).fill(false));
			setActiveId(next.layers[next.layers.length - 1]?.id ?? null);
			setFocusMode(false);
			window.scrollTo(0, 0);
		},
		[setEntry],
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

	useDraftAutosave(doc, presetId);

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
		(preset: GradientPreset) =>
			openDocument(cloneDocument(preset.document), preset.id),
		[openDocument],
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
	const openCleanPreview = (event: MouseEvent<HTMLButtonElement>) => {
		focusOpener.current = event.currentTarget;
		setFocusMode(true);
	};

	const shuffle = () => {
		set(randomizeDocument(getSnapshot(), locks));
		toast("Shuffled colours", { description: "Undo to step back." });
	};

	const reset = () => {
		const preset = PRESETS.find((item) => item.id === presetId);
		const next = cloneDocument(preset ? preset.document : DEFAULT_DOCUMENT);
		openDocument(next, preset?.id ?? DEFAULT_PRESET_ID);
		toast(`Reset to “${preset ? preset.name : DEFAULT_DOCUMENT.name}”`);
	};

	const togglePlaying = () => {
		if (playing) freezePhase();
		setPlaying((value) => !value);
	};

	const openExport = () => setExportDoc(getSnapshot());
	const closeExport = () => setExportDoc(null);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (exportDoc || document.querySelector("dialog[open]")) return;
			if (event.key === "Escape" && focusMode) {
				setFocusMode(false);
				return;
			}
			const mod = event.metaKey || event.ctrlKey;
			if (!mod || focusMode || isTypingTarget(event.target)) return;
			const key = event.key.toLowerCase();
			if (key === "z" && !event.shiftKey) {
				event.preventDefault();
				undo();
			} else if ((key === "z" && event.shiftKey) || key === "y") {
				event.preventDefault();
				redo();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [undo, redo, focusMode, exportDoc]);

	const activePreset = PRESETS.find((item) => item.id === presetId);
	const field = doc.field;
	const overlay = (
		<>
			{!focusMode && (
				<button
					type="button"
					className="gp-expand-art"
					aria-label="Expand artwork"
					onClick={openCleanPreview}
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
						className="gp-button gp-button--primary gp-toolbar__export"
						aria-label="Export"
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
							onRemix={() => set(remixDocument(getSnapshot(), locks))}
							getSnapshot={getSnapshot}
							onFieldChange={updateField}
							onDocumentChange={updateFieldDocument}
							onCommit={commit}
							onShufflePalette={shuffle}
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
			</main>

			<div ref={previewControls} className="gp-dock">
				<div className="gp-artwork-info">
					{field && !isStaticFieldMode(field.mode) && (
						<IconButton
							label={playing ? "Pause motion" : "Play motion"}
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
					{!field && (
						<IconButton label="Shuffle colours" onClick={shuffle}>
							<Shuffle size={16} aria-hidden="true" />
						</IconButton>
					)}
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
					<IconButton label="Clean preview" onClick={openCleanPreview}>
						<Maximize2 size={17} aria-hidden="true" />
					</IconButton>
				</div>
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
