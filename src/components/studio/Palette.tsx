import { ArrowLeftRight, LayoutGrid, Lock, LockOpen, X } from "lucide-react";
import {
	type CSSProperties,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { type GradientDocument, previewDataUrl } from "@/lib/gradients";
import { brandPalette, findColors } from "@/lib/gradients/brand";
import {
	invertPalette,
	paletteVariations,
	pastePalette,
} from "@/lib/gradients/palette";
import "./palette.css";

const ROLES = ["Shadow", "Deep", "Mid", "Bright", "Glow", "Light"];

/** Ink for the lock drawn straight on a swatch, whichever of the two reads best. */
function inkOn(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

interface PaletteProps {
	doc: GradientDocument;
	locks: boolean[];
	onLocksChange: (locks: boolean[]) => void;
	onChange: (palette: string[], transient?: boolean) => void;
	onCommit: () => void;
	getSnapshot: () => GradientDocument;
}

interface Choices {
	source: GradientDocument;
	locks: boolean[];
	options: { palette: string[]; url: string | null }[];
}

export function Palette({
	doc,
	locks,
	onLocksChange,
	onChange,
	onCommit,
	getSnapshot,
}: PaletteProps) {
	const titleId = useId();
	const errorId = useId();
	const [input, setInput] = useState("");
	const [error, setError] = useState("");
	const [choices, setChoices] = useState<Choices | null>(null);
	const generateButton = useRef<HTMLButtonElement>(null);
	const alternatives = useRef<HTMLDivElement>(null);
	const { mode, palette } = doc.field;
	const ordered = mode !== "mesh" && mode !== "retro" && mode !== "pattern";
	const allLocked = palette.every((_, i) => locks[i]);
	const inverted = invertPalette(palette, locks);
	const unchanged = (next: string[]) =>
		next.every((color, i) => color === palette[i]);

	const applyHex = () => {
		const parsed = pastePalette(input, palette, locks);
		if ("error" in parsed) {
			setError(parsed.error);
			return;
		}
		// A few brand colours need a ramp around them. Filling Shadow and Deep
		// would leave the previous artwork's colours in the rest.
		const codes = input.trim().split(/[\s,;]+/);
		if (codes.length <= 3 && !locks.some(Boolean)) {
			// The # is optional here, but not when searching through prose.
			const brand = codes.map((code) => code.replace(/^#?/, "#")).join(" ");
			const built = brandPalette(findColors(brand));
			if (!unchanged(built.palette)) onChange(built.palette);
			onLocksChange(built.locks);
		} else if (!unchanged(parsed.palette)) onChange(parsed.palette);
		setInput("");
		setError("");
	};

	// Snapshot once per request. All six previews use the same animation phase,
	// and trying them out never adds intermediate entries to document history.
	const generate = () => {
		const options = paletteVariations(getSnapshot(), locks).map((variation) => {
			let url: string | null = null;
			try {
				url = previewDataUrl(variation, 224);
			} catch {
				// The palette strip remains usable without WebGL.
			}
			return { palette: variation.field.palette, url };
		});
		setChoices({ source: doc, locks, options });
	};
	const activeChoices =
		choices?.source === doc && choices.locks === locks ? choices.options : null;
	useLayoutEffect(() => {
		if (activeChoices)
			alternatives.current?.scrollIntoView({ block: "nearest" });
	}, [activeChoices]);
	const dismiss = () => {
		setChoices(null);
		generateButton.current?.focus({ preventScroll: true });
	};

	return (
		<section className="gp-section gp-palette" aria-labelledby={titleId}>
			<div className="gp-section__head gp-palette__head">
				<h2 id={titleId} className="gp-overline">
					Palette
				</h2>
				<span className="gp-note">
					{ordered ? "shadow → light" : "six colour inks"}
				</span>
			</div>
			<ul className="gp-wells">
				{palette.map((color, index) => {
					const label = `Colour ${index + 1}${ordered ? `, ${ROLES[index]}` : ""}`;
					const Icon = locks[index] ? Lock : LockOpen;
					return (
						<li
							key={label}
							className="gp-well"
							style={
								{ "--well": color, "--well-ink": inkOn(color) } as CSSProperties
							}
							title={`${label} · ${color}`}
						>
							<input
								type="color"
								aria-label={`${label} (${color})`}
								value={color}
								disabled={locks[index]}
								onChange={(event) => {
									const next = [...palette];
									next[index] = event.target.value;
									onChange(next, true);
								}}
								onBlur={onCommit}
							/>
							<span className="gp-palette__hex" aria-hidden="true">
								{color.slice(1)}
							</span>
							<button
								type="button"
								className="gp-palette__lock"
								aria-pressed={!!locks[index]}
								aria-label={`Lock colour ${index + 1}`}
								title={
									locks[index]
										? "Unlock colour"
										: "Keep this colour when changing palettes"
								}
								onClick={() => {
									setError("");
									onLocksChange(
										palette.map((_, i) =>
											i === index ? !locks[i] : !!locks[i],
										),
									);
								}}
							>
								<Icon size={13} strokeWidth={2.25} aria-hidden="true" />
							</button>
						</li>
					);
				})}
			</ul>
			<div className="gp-pair">
				<button
					ref={generateButton}
					type="button"
					className="gp-button"
					onClick={generate}
					disabled={allLocked}
					title="Generate six palette variations"
				>
					<LayoutGrid size={14} aria-hidden="true" />
					Variations
				</button>
				<button
					type="button"
					className="gp-button"
					onClick={() => onChange(inverted)}
					disabled={unchanged(inverted)}
					title="Reverse the order of unlocked colours"
				>
					<ArrowLeftRight size={14} aria-hidden="true" />
					Invert
				</button>
			</div>
			{activeChoices && (
				<div className="gp-palette__alternatives" ref={alternatives}>
					<div className="gp-section__head">
						<p className="gp-note" role="status">
							{activeChoices.every(({ url }) => url)
								? "Choose a variation to apply it."
								: "Artwork unavailable. Choose a palette."}
						</p>
						<button
							type="button"
							className="gp-icon-button"
							aria-label="Close variations"
							onClick={dismiss}
						>
							<X size={15} aria-hidden="true" />
						</button>
					</div>
					<div
						className="gp-palette__grid"
						data-portrait={
							["4:5", "9:16"].includes(doc.aspectRatio) || undefined
						}
					>
						{activeChoices.map(({ palette: next, url }, index) => (
							<button
								type="button"
								key={next.join()}
								className="gp-palette__choice"
								aria-label={`Apply variation ${index + 1}`}
								title={next.join(" ")}
								onClick={() => {
									onChange(next);
									dismiss();
								}}
							>
								{url && <img src={url} alt="" draggable={false} />}
								<span aria-hidden="true">
									{next.map((color, position) => (
										<span key={ROLES[position]} style={{ background: color }} />
									))}
								</span>
							</button>
						))}
					</div>
				</div>
			)}
			<div className="gp-palette__import">
				<input
					className="gp-input"
					aria-label="Paste HEX colours"
					aria-invalid={!!error}
					aria-describedby={error ? errorId : undefined}
					value={input}
					disabled={allLocked}
					placeholder="Paste HEX colours"
					title="Paste up to three HEX colours to build a palette around them, or more to fill swatches in order"
					autoComplete="off"
					spellCheck={false}
					onPaste={(event) => {
						// Single-line inputs strip newlines between pasted HEX codes.
						const text = event.clipboardData.getData("text");
						if (!/[\n\r]/.test(text)) return;
						event.preventDefault();
						setInput(text.replace(/[\n\r]+/g, " "));
						setError("");
					}}
					onChange={(event) => {
						setInput(event.target.value);
						setError("");
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter" && input.trim()) applyHex();
					}}
				/>
				<button
					type="button"
					className="gp-button"
					disabled={allLocked || !input.trim()}
					onClick={applyHex}
				>
					Apply
				</button>
			</div>
			{error && (
				<p id={errorId} className="gp-note" role="alert">
					{error}
				</p>
			)}
			{allLocked && (
				<p className="gp-note">Unlock a swatch to change colours.</p>
			)}
		</section>
	);
}
