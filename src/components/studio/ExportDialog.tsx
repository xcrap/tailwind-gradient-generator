import { Check, Copy, Download, X } from "lucide-react";
import {
	type CSSProperties,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type BackgroundStyle,
	codeBlob,
	createExportSession,
	type ExportFormat,
	exportDimensions,
	exportFileName,
	type GradientDocument,
	getDimensions,
	isStaticFieldMode,
	saveExport,
} from "@/lib/gradients";
import { stillCss } from "@/lib/gradients/still";
import "./export.css";

const FORMATS = {
	css: "CSS",
	tailwind: "Tailwind v4",
	html: "HTML",
	svg: "SVG",
	json: "JSON",
	png: "PNG",
};
const STYLES = {
	embedded: "Embedded PNG",
	linked: "Separate PNG",
	editable: "Editable CSS",
};
const PNG_WIDTHS = [1280, 1920, 2560, 3840];

function hintFor(
	doc: GradientDocument,
	format: ExportFormat,
	style: BackgroundStyle,
) {
	if (format === "json")
		return "Save the editable project and reopen it in Gradient Generator.";
	if (!doc.field) return "This export uses the original SVG layers.";
	if (format === "html")
		return "A responsive page with no external assets. It requires WebGL and respects reduced motion.";
	if (format === "svg")
		return "An SVG containing a PNG snapshot. The artwork is a single image.";
	if (format === "png") return "A full resolution snapshot of this frame.";
	if (style === "editable")
		return "Edit the six colour variables. CSS approximates the blending and leaves out grain.";
	if (style === "linked")
		return `Download both files and keep ${exportFileName(doc, "png")} beside the code.`;
	return "A PNG snapshot embedded in the code. No separate file required.";
}

function formatSize(bytes: number) {
	if (bytes < 1000) return `${bytes} B`;
	return bytes >= 1000000
		? `${(bytes / 1000000).toFixed(2)} MB`
		: `${(bytes / 1000).toFixed(1)} kB`;
}

type Session = ReturnType<typeof createExportSession>;
type Output = {
	code?: string;
	file?: Blob;
	preview?: string;
	error?: string;
};

function prepare(
	session: Session,
	format: ExportFormat,
	style: BackgroundStyle,
	width?: number,
): Output {
	try {
		if (format === "png") return { preview: session.image(960) };
		if (style === "linked" && width) session.image(width);
		const code = session.code(format, style);
		const result: Output = { code, file: codeBlob(format, code) };
		if (style === "editable") {
			// Native CSS can still be exported if there is no GPU to compare against.
			try {
				result.preview = session.image(480);
			} catch {
				result.preview = undefined;
			}
		}
		return result;
	} catch (error) {
		return {
			error:
				error instanceof Error
					? error.message
					: "Could not capture this frame.",
		};
	}
}

interface ExportDialogProps {
	open: boolean;
	doc: GradientDocument;
	onClose: () => void;
}

export function ExportDialog({ open, doc, onClose }: ExportDialogProps) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const [format, setFormat] = useState<ExportFormat>("css");
	const [style, setStyle] = useState<BackgroundStyle>("embedded");
	const [pngWidth, setPngWidth] = useState(1920);
	const titleId = useId();
	const widthId = useId();
	const canEdit = doc.field?.mode === "still";
	const hasStyles = !!doc.field && (format === "css" || format === "tailwind");
	const selected =
		hasStyles && (style !== "editable" || canEdit) ? style : "embedded";
	const linked = selected === "linked";
	const dimensions = exportDimensions(doc, format, selected, pngWidth);
	const [w, h] = doc.aspectRatio.split(":").map(Number);
	const ratioStyle = { "--export-ratio": w / h } as CSSProperties;
	const session = useMemo(
		() => (open ? createExportSession(doc) : null),
		[open, doc],
	);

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
							{doc.field &&
								!isStaticFieldMode(doc.field.mode) &&
								doc.field.speed > 0 && (
									<p className="gp-dialog__lede">
										This frame is paused. HTML keeps the motion.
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

					<fieldset className="gp-formats" aria-label="Export format">
						{(Object.keys(FORMATS) as ExportFormat[]).map((value) => (
							<button
								key={value}
								type="button"
								className="gp-chip"
								aria-pressed={format === value}
								onClick={() => setFormat(value)}
							>
								{FORMATS[value]}
							</button>
						))}
					</fieldset>
					{hasStyles && (
						<fieldset
							className="gp-formats gp-export__style"
							aria-label="Background type"
						>
							{(Object.keys(STYLES) as BackgroundStyle[]).map(
								(value) =>
									(value !== "editable" || canEdit) && (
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
					)}
					<p className="gp-hint">{hintFor(doc, format, selected)}</p>
					{format === "png" && (
						<div className="gp-field gp-export__width">
							<label htmlFor={widthId} className="gp-label">
								Width
							</label>
							<select
								id={widthId}
								className="gp-select"
								value={pngWidth}
								onChange={(event) => setPngWidth(Number(event.target.value))}
							>
								{PNG_WIDTHS.map((width) => {
									const size = getDimensions(doc.aspectRatio, width);
									return (
										<option key={width} value={width}>
											{size.width} × {size.height} px
										</option>
									);
								})}
							</select>
						</div>
					)}
					<ExportOutput
						key={format + selected}
						session={session}
						doc={doc}
						format={format}
						style={selected}
						width={linked || format === "png" ? dimensions?.width : undefined}
						meta={
							dimensions
								? `${doc.aspectRatio} · ${dimensions.width} × ${dimensions.height}`
								: format === "json"
									? `Project · ${doc.aspectRatio}`
									: format === "html"
										? "Responsive"
										: `Responsive · ${doc.aspectRatio}`
						}
					/>
				</div>
			)}
		</dialog>
	);
}

function ExportOutput({
	session,
	doc,
	format,
	style,
	width,
	meta,
}: {
	session: Session;
	doc: GradientDocument;
	format: ExportFormat;
	style: BackgroundStyle;
	width?: number;
	meta: string;
}) {
	const codeId = useId();
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState(false);
	const [full, setFull] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [output, setOutput] = useState<Output>();
	const linkedWidth = style === "linked" ? width : undefined;
	const native = style === "editable" ? stillCss(doc) : null;
	useEffect(() => {
		setOutput(prepare(session, format, style, linkedWidth));
	}, [session, format, style, linkedWidth]);

	const label = format === "tailwind" ? "Tailwind" : FORMATS[format];
	const code = output?.code ?? "";
	const abbreviated = code.length > 20000;
	const preview =
		abbreviated && !full
			? `${code.slice(0, 480)}\n…\n${code.slice(-120)}`
			: code;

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
			const file = target === "png" ? await session.png(width) : output?.file;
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
						HTML{doc.field?.mode === "still" ? " or use Editable CSS" : ""}.
					</p>
					<button
						type="button"
						className="gp-button"
						onClick={() =>
							setOutput(prepare(session, format, style, linkedWidth))
						}
					>
						Try again
					</button>
				</div>
			) : !output ? (
				<p className="gp-note" role="status">
					Preparing…
				</p>
			) : format === "png" ? (
				<div className="gp-png__preview">
					<img
						src={output.preview}
						alt="Full PNG composition"
						draggable={false}
					/>
				</div>
			) : (
				<>
					{native && (
						<div className="gp-export__comparison">
							<figure>
								<div className="gp-png__preview">
									{output.preview && (
										<img src={output.preview} alt="" draggable={false} />
									)}
								</div>
								<figcaption>
									{output.preview ? "Original" : "Original needs WebGL"}
								</figcaption>
							</figure>
							<figure>
								<div
									className="gp-png__preview"
									style={{
										...native.variables,
										backgroundImage: native.backgroundImage,
									}}
								/>
								<figcaption>Editable CSS</figcaption>
							</figure>
						</div>
					)}
					{abbreviated && (
						<div className="gp-export__excerpt">
							<p className="gp-note">
								{full
									? "Full code"
									: "Short preview. Copy and download include all code."}
							</p>
							<button
								className="gp-chip"
								type="button"
								onClick={() => setFull((v) => !v)}
							>
								{full ? "Short preview" : "Show full code"}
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
					{format !== "png" && (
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
							onClick={() => download("png")}
							disabled={busy || !code}
						>
							Download PNG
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
