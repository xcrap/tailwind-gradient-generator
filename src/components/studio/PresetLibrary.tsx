import { Heart, Search, X } from "lucide-react";
import {
	memo,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	CATEGORIES,
	type GradientPreset,
	PRESETS,
	previewDataUrl,
} from "@/lib/gradients";
import { BrandColors } from "./BrandColors";
import { recolor } from "./recolor";

/* ---------- Thumbnails ----------
 * Rendered once each by the shared engine, one per idle slot, then cached
 * for the session. Never more than one snapshot in flight.
 */

const THUMB_WIDTH = 256;
const thumbCache = new Map<string, string | null>();
const thumbRequests = new Map<string, Promise<string | null>>();
let thumbChain: Promise<unknown> = Promise.resolve();

const idle = () =>
	new Promise<void>((resolve) => {
		if (typeof window.requestIdleCallback === "function") {
			window.requestIdleCallback(() => resolve(), { timeout: 400 });
		} else {
			window.setTimeout(resolve, 16);
		}
	});

const thumbKey = (preset: GradientPreset, palette: string[] | null) =>
	palette ? `${preset.id}|${palette.join()}` : preset.id;

function requestThumbnail(
	preset: GradientPreset,
	palette: string[] | null,
	wanted: () => boolean,
): Promise<string | null> {
	const key = thumbKey(preset, palette);
	if (thumbCache.has(key)) {
		return Promise.resolve(thumbCache.get(key) ?? null);
	}
	let request = thumbRequests.get(key);
	if (!request) {
		request = thumbChain.then(async () => {
			await idle();
			// The colours changed while this one waited its turn.
			if (!wanted()) {
				thumbRequests.delete(key);
				return null;
			}
			try {
				const url = await previewDataUrl(
					{ ...recolor(preset.document, palette), grain: 0 },
					THUMB_WIDTH,
				);
				thumbCache.set(key, url || null);
			} catch {
				thumbCache.set(key, null);
			}
			return thumbCache.get(key) ?? null;
		});
		thumbChain = request;
		thumbRequests.set(key, request);
	}
	return request;
}

/** Keep the original thumbnails and those in the current brand colours. */
function forgetThumbnails(palette: string[] | null) {
	const suffix = palette ? `|${palette.join()}` : null;
	for (const cache of [thumbCache, thumbRequests])
		for (const key of cache.keys())
			if (key.includes("|") && !(suffix && key.endsWith(suffix)))
				cache.delete(key);
}

function useThumbnail(preset: GradientPreset, palette: string[] | null) {
	const target = useRef<HTMLSpanElement>(null);
	const key = thumbKey(preset, palette);
	const [loaded, setLoaded] = useState({
		key,
		url: thumbCache.get(key) ?? null,
	});
	useEffect(() => {
		const element = target.current;
		if (!element) return;
		if (thumbCache.has(key)) {
			setLoaded({ key, url: thumbCache.get(key) ?? null });
			return;
		}
		let live = true;
		// Render only the visible rows and the next row in either direction.
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry.isIntersecting) return;
				observer.disconnect();
				requestThumbnail(preset, palette, () => live).then((url) => {
					if (live) setLoaded({ key, url });
				});
			},
			{ root: element.closest(".gp-preset-list"), rootMargin: "145px" },
		);
		observer.observe(element);
		return () => {
			live = false;
			observer.disconnect();
		};
	}, [preset, palette, key]);
	return { url: loaded.key === key ? loaded.url : null, target };
}

/* ---------- Library ---------- */

const ALL = "All";

interface PresetLibraryProps {
	activePresetId: string | null;
	favorites: string[];
	brand: string[];
	/** Six swatches built from `brand`, or null to show original colours. */
	palette: string[] | null;
	onBrandChange: (colors: string[]) => void;
	onApply: (preset: GradientPreset) => void;
	onToggleFavorite: (id: string) => void;
}

export function PresetLibrary({
	activePresetId,
	favorites,
	brand,
	palette,
	onBrandChange,
	onApply,
	onToggleFavorite,
}: PresetLibraryProps) {
	useEffect(() => forgetThumbnails(palette), [palette]);
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState(ALL);
	const deferredQuery = useDeferredValue(query);
	const [onlyFavorites, setOnlyFavorites] = useState(false);
	const list = useRef<HTMLUListElement>(null);

	// Show the restored artwork without losing the browsing position on edits.
	const results = useMemo(() => {
		const needle = deferredQuery.trim().toLowerCase();
		return PRESETS.filter((preset) => {
			if (onlyFavorites && !favorites.includes(preset.id)) return false;
			if (category !== ALL && preset.category !== category) {
				return false;
			}
			if (!needle) return true;
			return `${preset.name} ${preset.category} ${preset.description}`
				.toLowerCase()
				.includes(needle);
		});
	}, [deferredQuery, category, favorites, onlyFavorites]);

	return (
		<section className="gp-library" aria-label="Preset library">
			<div className="gp-search">
				<Search aria-hidden="true" size={14} />
				<label htmlFor="gp-preset-search" className="sr-only">
					Search presets
				</label>
				<input
					id="gp-preset-search"
					type="search"
					placeholder="Search presets"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
				{query && (
					<button
						type="button"
						className="gp-search__clear"
						aria-label="Clear search"
						onClick={() => setQuery("")}
					>
						<X size={13} aria-hidden="true" />
					</button>
				)}
			</div>

			<div className="gp-filters">
				<select
					className="gp-select"
					aria-label="Filter presets by category"
					value={category}
					onChange={(event) => setCategory(event.target.value)}
				>
					<option value={ALL}>All styles ({PRESETS.length})</option>
					{CATEGORIES.map((name) => (
						<option value={name} key={name}>
							{name}
						</option>
					))}
				</select>
				<button
					type="button"
					className="gp-button"
					aria-pressed={onlyFavorites}
					onClick={() => setOnlyFavorites((previous) => !previous)}
				>
					<Heart
						size={15}
						aria-hidden="true"
						fill={onlyFavorites ? "currentColor" : "none"}
					/>{" "}
					Favorites
				</button>
			</div>
			<BrandColors colors={brand} onChange={onBrandChange} />
			<p className="sr-only" aria-live="polite">
				{results.length} presets shown
				{palette && " in your colours"}
			</p>

			{results.length === 0 ? (
				<div className="gp-empty">
					{onlyFavorites && !favorites.length ? (
						<p>Use the heart on a preset to save it here.</p>
					) : (
						<p>No matching presets.</p>
					)}
					<button
						type="button"
						className="gp-button"
						onClick={() => {
							setCategory(ALL);
							setQuery("");
							setOnlyFavorites(false);
						}}
					>
						Show all presets
					</button>
				</div>
			) : (
				<ul ref={list} className="gp-preset-list">
					{results.map((preset) => (
						<PresetRow
							key={preset.id}
							preset={preset}
							palette={palette}
							active={preset.id === activePresetId}
							favorite={favorites.includes(preset.id)}
							onApply={onApply}
							onToggleFavorite={onToggleFavorite}
						/>
					))}
				</ul>
			)}
		</section>
	);
}

interface PresetRowProps {
	preset: GradientPreset;
	palette: string[] | null;
	active: boolean;
	favorite: boolean;
	onApply: (preset: GradientPreset) => void;
	onToggleFavorite: (id: string) => void;
}

const PresetRow = memo(function PresetRow({
	preset,
	palette,
	active,
	favorite,
	onApply,
	onToggleFavorite,
}: PresetRowProps) {
	const { url: thumbnail, target } = useThumbnail(preset, palette);
	const fallback = palette ??
		preset.document.field?.palette ?? [
			preset.document.background,
			preset.document.background,
		];
	return (
		<li className="gp-preset" data-active={active ? "" : undefined}>
			<button
				type="button"
				className="gp-preset__apply"
				aria-pressed={active}
				aria-label={`${preset.name}, ${preset.category}. ${preset.description}`}
				onClick={() => onApply(preset)}
			>
				<span
					ref={target}
					className="gp-preset__thumb"
					style={{
						background: `linear-gradient(135deg, ${fallback.join(", ")})`,
					}}
				>
					{thumbnail && <img src={thumbnail} alt="" draggable={false} />}
				</span>
				<span className="gp-preset__name">{preset.name}</span>
			</button>
			<button
				type="button"
				className="gp-preset__fav"
				aria-pressed={favorite}
				aria-label={
					favorite
						? `Remove ${preset.name} from favorites`
						: `Add ${preset.name} to favorites`
				}
				onClick={() => onToggleFavorite(preset.id)}
			>
				<Heart
					size={15}
					aria-hidden="true"
					fill={favorite ? "currentColor" : "none"}
				/>
			</button>
		</li>
	);
});
