import { Check, Copy, Download, X } from "lucide-react";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type BackgroundStyle,
	type CodeFormat,
	canEncodeVideo,
	canEncodeWebp,
	codeBlob,
	createExportSession,
	differencePercent,
	type ExportFormat,
	exportDimensions,
	exportFileName,
	type GradientDocument,
	getDimensions,
	type Headline,
	headlineCss,
	isImageFormat,
	isStaticFieldMode,
	LOOP_SECONDS,
	MOVEMENTS,
	type Movement,
	nativeCss,
	saveExport,
	siteImage,
	tailwindName,
	videoSize,
} from "@/lib/gradients";
import { formatSize } from "./format";
import { LoopVideo } from "./LoopVideo";
import { checkHeadline, type HeadlineCheck } from "./readability";
import "./export.css";

const FORMATS = {
	css: "CSS",
	tailwind: "Tailwind v4",
	react: "React",
	html: "HTML",
	webp: "WebP",
	png: "PNG",
	mp4: "Looping MP4",
	svg: "SVG",
	json: "JSON",
};
const PURPOSES: {
	id: Purpose;
	label: string;
	formats: ExportFormat[];
}[] = [
	{
		id: "site",
		label: "Use on a site",
		formats: ["css", "tailwind", "react", "html"],
	},
	{
		id: "image",
		label: "Save an image",
		formats: ["webp", "png", "svg", "mp4"],
	},
	{ id: "project", label: "Keep editing", formats: ["json"] },
];
type Purpose = "site" | "image" | "project";
const STYLES = {
	embedded: "Image in the code",
	linked: "Separate image",
	native: "CSS gradients",
};
const IMAGE_WIDTHS = [1280, 1920, 2560, 3840];
const VIDEO_SIZES = [1280, 1920, 2560];

function hintFor(
	doc: GradientDocument,
	format: ExportFormat,
	style: BackgroundStyle,
) {
	if (format === "json")
		return "Save the editable project and reopen it in Gradient Generator.";
	if (format === "webp")
		return "The best choice for the web. Fine grain is smoothed.";
	if (format === "png")
		return "A lossless copy that keeps every speck of grain, so the file is large.";
	if (!doc.field) return "This export uses the original SVG layers.";
	if (format === "mp4")
		return "The motion swings out and back, so the loop never jumps.";
	if (format === "react")
		return "One file with no packages to install. It pauses off screen and respects reduced motion.";
	if (format === "html")
		return "A complete page with no external files. It pauses off screen and respects reduced motion.";
	if (format === "svg")
		return "An SVG containing a PNG snapshot. The artwork is a single image.";
	const use =
		format === "tailwind"
			? `Add this to your main CSS file and use the class bg-${tailwindName(doc)}. `
			: "";
	if (style === "native")
		return nativeCss(doc.field.mode) === "editable"
			? `${use}Edit the six palette colours. CSS approximates the blending and leaves out grain.`
			: `${use}An approximation with no image. It softens folds and leaves out grain.`;
	if (style === "linked")
		return `${use}Download both files and keep ${exportFileName(doc, siteImage().format)} beside the code.`;
	return `${use}The image travels inside the code, so there is no other file to add.`;
}

/** Collapse embedded images in place, so the code around them can be read. */
function shorten(code: string) {
	return code.replace(
		/data:[^"']{200,}/g,
		(url) => `${url.slice(0, 40)}… ${formatSize(url.length)} …`,
	);
}

const isCode = (format: ExportFormat): format is CodeFormat =>
	!isImageFormat(format) && format !== "mp4";

const reason = (error: unknown) =>
	error instanceof Error ? error.message : "Could not capture this frame.";

type Session = ReturnType<typeof createExportSession>;
type Output = {
	code?: string;
	file?: Blob;
	preview?: string;
	native?: ReturnType<Session["native"]>;
	error?: string;
};

function prepare(
	session: Session,
	format: ExportFormat,
	style: BackgroundStyle,
	width: number,
	headline?: Headline,
): Output {
	const still = isImageFormat(format) ? format : siteImage().format;
	let preview: string | undefined;
	try {
		preview = session.image(960, still);
	} catch (error) {
		// Some code can be saved without a GPU, but an image cannot.
		if (!isCode(format)) return { error: reason(error) };
	}
	if (!isCode(format)) return { preview };
	try {
		if (style === "linked") session.image(width, still);
		const code = session.code(format, style, headline);
		return {
			code,
			preview,
			file: codeBlob(format, code),
			native: style === "native" ? session.native() : undefined,
		};
	} catch (error) {
		return { error: reason(error) };
	}
}

/** Checks the headline while it is part of the export. Undefined until ready. */
function useHeadlineCheck(doc: GradientDocument, headline?: Headline) {
	const [state, setState] = useState<{
		doc: GradientDocument;
		headline: Headline;
		check: HeadlineCheck | null;
	}>();
	useEffect(() => {
		if (!headline) return;
		let current = true;
		const show = (check: HeadlineCheck | null) =>
			current && setState({ doc, headline, check });
		checkHeadline(doc, headline).then(show, () => show(null));
		return () => {
			current = false;
		};
	}, [doc, headline]);
	return state?.doc === doc && state.headline === headline
		? state.check
		: undefined;
}

interface ExportDialogProps {
	open: boolean;
	doc: GradientDocument;
	/** Set while the headline preview is on. */
	headline?: Headline;
	onClose: () => void;
}

export function ExportDialog({
	open,
	doc,
	headline,
	onClose,
}: ExportDialogProps) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const [purpose, setPurpose] = useState<Purpose>("site");
	const [formats, setFormats] = useState<Record<Purpose, ExportFormat>>(() => ({
		site: "css",
		image: canEncodeWebp() ? "webp" : "png",
		project: "json",
	}));
	const [style, setStyle] = useState<BackgroundStyle>("embedded");
	const [imageWidth, setImageWidth] = useState(1920);
	const [videoLong, setVideoLong] = useState(1920);
	const [seconds, setSeconds] = useState<number>(10);
	const [movement, setMovement] = useState<Movement>("flowing");
	const movementId = useId();
	const [video, setVideo] = useState<string | null>(null);
	const [withHeadline, setWithHeadline] = useState(true);
	const headlineId = useId();
	const lengthId = useId();
	const titleId = useId();
	const widthId = useId();
	const formatId = useId();
	const styleId = useId();
	const moving =
		!!doc.field && !isStaticFieldMode(doc.field.mode) && doc.field.speed > 0;
	const hasVideo =
		!!doc.field && !isStaticFieldMode(doc.field.mode) && canEncodeVideo();
	const available: Partial<Record<ExportFormat, boolean>> = {
		webp: canEncodeWebp(),
		react: !!doc.field,
		mp4: hasVideo,
	};
	const choices =
		PURPOSES.find((group) => group.id === purpose)?.formats.filter(
			(value) => available[value] ?? true,
		) ?? [];
	const format = choices.includes(formats[purpose])
		? formats[purpose]
		: choices[0];
	const canCarryText = format === "html" || format === "react";
	const wanted =
		open && doc.field && canCarryText && withHeadline ? headline : undefined;
	const check = useHeadlineCheck(doc, wanted);
	// Without a graphics card there is nothing to measure, so keep the text as set.
	const included = wanted && (check?.headline ?? wanted);
	const checking = !!wanted && check === undefined;
	const hasNative = nativeCss(doc.field?.mode) !== null;
	const hasStyles = !!doc.field && (format === "css" || format === "tailwind");
	const selected =
		hasStyles && (style !== "native" || hasNative) ? style : "embedded";
	const dimensions = exportDimensions(
		doc,
		format,
		selected,
		format === "mp4" ? videoLong : imageWidth,
	);
	const width = dimensions?.width ?? 1920;
	const [w, h] = doc.aspectRatio.split(":").map(Number);
	const ratioStyle = { "--export-ratio": w / h } as CSSProperties;
	const session = useMemo(
		() => (open ? createExportSession(doc) : null),
		[open, doc],
	);

	const request = `${format} ${selected} ${width} ${included ? JSON.stringify(included) : ""}`;
	const [prepared, setPrepared] = useState<{
		session: Session;
		request: string;
		output: Output;
	}>();
	const load = useCallback(() => {
		if (!session) {
			setPrepared(undefined);
			return;
		}
		if (checking) return;
		let current = true;
		const output = prepare(session, format, selected, width, included);
		const show = (next: Output) =>
			current && setPrepared({ session, request, output: next });
		show(output);
		// Encode images up front to show the size before anyone downloads them.
		if (isImageFormat(format) && !output.error)
			session.blob(width, format).then(
				(file) => show({ ...output, file }),
				(error) => show({ error: reason(error) }),
			);
		return () => {
			current = false;
		};
	}, [session, format, selected, width, request, checking, included]);
	useEffect(() => load(), [load]);
	// Keep the last preview on screen while the next format is prepared.
	const latest = prepared?.session === session ? prepared?.output : undefined;
	const output = prepared?.request === request ? latest : undefined;

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		if (open && !dialog.open) {
			try {
				dialog.showModal();
			} catch {
				dialog.setAttribute("open", "");
			}
		} else if (!open && dialog.open) {
			dialog.close();
		}
	}, [open]);

	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: Escape already dismisses the native dialog via onCancel.
		<dialog
			ref={dialogRef}
			className="gp-dialog gp-export"
			aria-labelledby={titleId}
			onClose={onClose}
			onCancel={onClose}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			{session && (
				<div className="gp-dialog__body" style={ratioStyle}>
					<header className="gp-dialog__head">
						<div>
							<h2 id={titleId} className="gp-dialog__title">
								Export <em>{doc.name}</em>
							</h2>
							{moving && (
								<p className="gp-dialog__lede">
									This frame is paused. React, HTML and MP4 keep the motion.
								</p>
							)}
						</div>
						<button
							type="button"
							className="gp-icon-button"
							aria-label="Close export"
							onClick={onClose}
						>
							<X size={18} aria-hidden="true" />
						</button>
					</header>

					<ExportStage
						doc={doc}
						output={latest}
						video={format === "mp4" ? video : null}
						headline={included}
					/>

					<div className="gp-export__options">
						<fieldset className="gp-segmented" aria-label="Purpose">
							{PURPOSES.map(({ id, label }) => (
								<button
									key={id}
									type="button"
									aria-pressed={purpose === id}
									onClick={() => setPurpose(id)}
								>
									{id === "image" && hasVideo ? "Image or video" : label}
								</button>
							))}
						</fieldset>
						{choices.length > 1 && (
							<div className="gp-export__row">
								<span id={formatId} className="gp-label">
									Format
								</span>
								<fieldset className="gp-formats" aria-labelledby={formatId}>
									{choices.map((value) => (
										<button
											key={value}
											type="button"
											className="gp-chip"
											aria-pressed={format === value}
											onClick={() =>
												setFormats((all) => ({ ...all, [purpose]: value }))
											}
										>
											{FORMATS[value]}
										</button>
									))}
								</fieldset>
							</div>
						)}
						{hasStyles && (
							<div className="gp-export__row">
								<span id={styleId} className="gp-label">
									Background
								</span>
								<fieldset className="gp-formats" aria-labelledby={styleId}>
									{(Object.keys(STYLES) as BackgroundStyle[]).map(
										(value) =>
											(value !== "native" || hasNative) && (
												<button
													key={value}
													type="button"
													className="gp-chip"
													aria-pressed={selected === value}
													onClick={() => setStyle(value)}
												>
													{STYLES[value]}
												</button>
											),
									)}
								</fieldset>
							</div>
						)}
						{isImageFormat(format) && (
							<div className="gp-export__row">
								<label htmlFor={widthId} className="gp-label">
									Size
								</label>
								<select
									id={widthId}
									className="gp-select"
									value={imageWidth}
									onChange={(event) =>
										setImageWidth(Number(event.target.value))
									}
								>
									{IMAGE_WIDTHS.map((value) => {
										const size = getDimensions(doc.aspectRatio, value);
										return (
											<option key={value} value={value}>
												{size.width} × {size.height} px
											</option>
										);
									})}
								</select>
							</div>
						)}
						{format === "mp4" && (
							<>
								<div className="gp-export__row">
									<label htmlFor={widthId} className="gp-label">
										Size
									</label>
									<select
										id={widthId}
										className="gp-select"
										value={videoLong}
										onChange={(event) =>
											setVideoLong(Number(event.target.value))
										}
									>
										{VIDEO_SIZES.map((value) => {
											const size = videoSize(doc, value);
											return (
												<option key={value} value={value}>
													{size.width} × {size.height} px
												</option>
											);
										})}
									</select>
								</div>
								<div className="gp-export__row">
									<span id={lengthId} className="gp-label">
										Length
									</span>
									<fieldset className="gp-formats" aria-labelledby={lengthId}>
										{LOOP_SECONDS.map((value) => (
											<button
												key={value}
												type="button"
												className="gp-chip"
												aria-pressed={seconds === value}
												onClick={() => setSeconds(value)}
											>
												{value} seconds
											</button>
										))}
									</fieldset>
								</div>
								<div className="gp-export__row">
									<span id={movementId} className="gp-label">
										Movement
									</span>
									<fieldset className="gp-formats" aria-labelledby={movementId}>
										{(Object.keys(MOVEMENTS) as Movement[]).map((value) => (
											<button
												key={value}
												type="button"
												className="gp-chip"
												aria-pressed={movement === value}
												onClick={() => setMovement(value)}
											>
												{value[0].toUpperCase() + value.slice(1)}
											</button>
										))}
									</fieldset>
								</div>
							</>
						)}
						{headline && doc.field && canCarryText && (
							<div className="gp-export__row">
								<label className="gp-export__check" htmlFor={headlineId}>
									<input
										id={headlineId}
										type="checkbox"
										checked={withHeadline}
										onChange={(event) => setWithHeadline(event.target.checked)}
									/>
									Include the headline
								</label>
							</div>
						)}
						<p className="gp-hint">{hintFor(doc, format, selected)}</p>
						{wanted && (
							<p className="gp-hint" role="status">
								{headlineNote(wanted, check, moving)}
							</p>
						)}
					</div>
					{format === "mp4" && dimensions && !latest?.error ? (
						<LoopVideo
							key={request + seconds + movement}
							doc={doc}
							width={dimensions.width}
							height={dimensions.height}
							seconds={seconds}
							movement={movement}
							onVideo={setVideo}
						/>
					) : (
						<ExportOutput
							key={format + selected}
							session={session}
							doc={doc}
							format={format}
							style={selected}
							width={width}
							output={output}
							onRetry={load}
							meta={
								dimensions
									? `${doc.aspectRatio} · ${dimensions.width} × ${dimensions.height}`
									: format === "json"
										? `Project · ${doc.aspectRatio}`
										: canCarryText
											? "Responsive"
											: `Responsive · ${doc.aspectRatio}`
							}
						/>
					)}
				</div>
			)}
		</dialog>
	);
}

function headlineNote(
	wanted: Headline,
	check: HeadlineCheck | null | undefined,
	moving: boolean,
) {
	if (check === undefined) return "Checking the headline…";
	if (check === null)
		return "The headline's contrast could not be checked in this browser.";
	const { headline, ratio } = check;
	const shade = headline.ink === "light" ? "dark" : "light";
	const tint =
		headline.opacity > wanted.opacity
			? `Added a ${headline.opacity}% ${shade} tint so the text stays readable. `
			: "";
	const range = moving ? " through the whole loop" : "";
	return `${tint}Contrast stays at ${(Math.floor(ratio * 10) / 10).toFixed(1)}:1 or better${range}, on desktop, tablet and phone.`;
}

function ExportStage({
	doc,
	output,
	video,
	headline,
}: {
	doc: GradientDocument;
	output?: Output;
	video?: string | null;
	headline?: Headline;
}) {
	const { preview, native } = output ?? {};
	// Hold the space while preparing, but not when there is nothing to show.
	if (output && !preview && !native) return null;
	const image = preview && (
		<img
			src={preview}
			alt={`${doc.name} at ${doc.aspectRatio}`}
			draggable={false}
		/>
	);
	if (!native)
		return (
			<div className="gp-export__stage">
				<div className="gp-png__preview">
					{video ? (
						<video
							src={video}
							aria-label={`${doc.name}, looping`}
							autoPlay
							controls
							loop
							muted
							playsInline
						/>
					) : (
						image
					)}
					{image && headline && (
						<>
							<style>{headlineCss(headline, "gp-hero")}</style>
							<div className="gp-hero-stage" aria-hidden="true">
								<div className="gp-hero-shade">
									<div className="gp-hero-area">
										<p className="gp-hero-title">{headline.text}</p>
									</div>
								</div>
							</div>
						</>
					)}
				</div>
			</div>
		);
	return (
		<div className="gp-export__stage gp-export__comparison">
			<figure>
				<div className="gp-png__preview">{image}</div>
				<figcaption>{image ? "Original" : "Original needs WebGL"}</figcaption>
			</figure>
			<figure>
				<div
					className="gp-png__preview"
					style={{
						...native.variables,
						backgroundImage: native.backgroundImage,
					}}
				/>
				<figcaption>
					CSS gradients
					{native.meanError !== undefined &&
						`, ${differencePercent(native.meanError)} difference`}
				</figcaption>
			</figure>
		</div>
	);
}

function ExportOutput({
	session,
	doc,
	format,
	style,
	width,
	meta,
	output,
	onRetry,
}: {
	session: Session;
	doc: GradientDocument;
	format: ExportFormat;
	style: BackgroundStyle;
	width: number;
	meta: string;
	output?: Output;
	onRetry: () => void;
}) {
	const codeId = useId();
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState(false);
	const [full, setFull] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");

	const label = format === "tailwind" ? "Tailwind" : FORMATS[format];
	const code = output?.code ?? "";
	const short = useMemo(() => shorten(code), [code]);
	const abbreviated = short !== code;
	const preview = full ? code : short;
	const loose = (output?.native?.meanError ?? 0) > 3.5;

	const copy = async () => {
		if (!code) return;
		setError("");
		setNotice("");
		try {
			await navigator.clipboard.writeText(code);
			setCopied(true);
			setNotice(`${label} copied to clipboard.`);
		} catch {
			setFull(true);
			setError(
				"Clipboard unavailable. Select the full code to copy it manually or download the file.",
			);
		}
	};

	const download = async (target: ExportFormat) => {
		setBusy(true);
		setError("");
		setNotice("");
		try {
			const file =
				target === format
					? (output?.file ??
						(isImageFormat(target) && (await session.blob(width, target))))
					: await session.blob(width, siteImage().format);
			if (!file) return;
			const name = exportFileName(doc, target);
			saveExport(file, name);
			setNotice(`Download started for ${name}.`);
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Unable to download this file.",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			{output?.error ? (
				<div className="gp-export__error" role="alert">
					<p>
						{output.error} Image exports need WebGL. You can still save JSON or
						HTML{doc.field?.mode === "still" ? " or use CSS gradients" : ""}.
					</p>
					<button type="button" className="gp-button" onClick={onRetry}>
						Try again
					</button>
				</div>
			) : !output ? (
				<>
					<p className={isCode(format) ? "sr-only" : "gp-note"} role="status">
						Preparing…
					</p>
					{/* Hold the space, so the dialog keeps its height. */}
					{isCode(format) && <div className="gp-code gp-code--empty" />}
				</>
			) : isImageFormat(format) ? null : (
				<>
					{loose && (
						<p className="gp-export__warning">
							CSS gradients cannot follow the detail in this artwork. Use an
							image for a faithful copy.
						</p>
					)}
					{abbreviated && (
						<div className="gp-export__excerpt">
							<p className="gp-note">
								{full
									? "Full code"
									: "The image data is shortened here. Copy and download include all of it."}
							</p>
							<button
								className="gp-chip"
								type="button"
								onClick={() => setFull((v) => !v)}
							>
								{full ? "Shorten" : "Show full code"}
							</button>
						</div>
					)}
					<div className="gp-code">
						<label htmlFor={codeId} className="sr-only">
							{label} code{abbreviated && !full ? " preview" : ""}
						</label>
						<textarea
							id={codeId}
							readOnly
							spellCheck={false}
							value={preview}
							onFocus={(event) => event.currentTarget.select()}
							onCopy={(event) => {
								if (
									abbreviated &&
									!full &&
									event.currentTarget.selectionStart === 0 &&
									event.currentTarget.selectionEnd === preview.length
								) {
									event.preventDefault();
									event.clipboardData.setData("text/plain", code);
								}
							}}
						/>
					</div>
				</>
			)}
			<footer className="gp-dialog__foot">
				{error && (
					<p className="gp-export__error" role="alert">
						{error}
					</p>
				)}
				<span role="status" className="sr-only">
					{notice}
				</span>
				<span className="gp-dialog__meta">
					{meta}
					{output?.file && ` · ${formatSize(output.file.size)}`}
				</span>
				<div className="gp-dialog__actions">
					{!isImageFormat(format) && (
						<button
							type="button"
							className="gp-button"
							onClick={copy}
							disabled={!code}
						>
							{copied ? (
								<Check size={15} aria-hidden="true" />
							) : (
								<Copy size={15} aria-hidden="true" />
							)}
							{copied ? "Copied" : "Copy"}
						</button>
					)}
					{style === "linked" && (
						<button
							type="button"
							className="gp-button"
							onClick={() => download(siteImage().format)}
							disabled={busy || !code}
						>
							Download {FORMATS[siteImage().format]}
						</button>
					)}
					<button
						type="button"
						className="gp-button gp-button--primary"
						onClick={() => download(format)}
						disabled={busy || !output || !!output.error}
						aria-busy={busy}
					>
						<Download size={15} aria-hidden="true" />
						{busy ? "Preparing…" : `Download ${label}`}
					</button>
				</div>
			</footer>
		</>
	);
}
