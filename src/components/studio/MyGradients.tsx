import { Copy, FolderOpen, Trash2, Upload, X } from "lucide-react";
import {
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import {
	ASPECT_RATIOS,
	type AspectRatio,
	type GradientDocument,
	previewDataUrl,
} from "@/lib/gradients";
import { availableName, groupVersions, parseGradient } from "./projects";
import {
	type GradientVersion,
	loadVersions,
	removeVersion,
	restoreVersion,
	type Snapshot,
	saveVersion,
} from "./storage";
import "./projects.css";

interface Props {
	doc: GradientDocument;
	presetId: string | null;
	getSnapshot?: () => GradientDocument;
	onOpen: (doc: GradientDocument, presetId: string | null) => void;
	onOpenChange?: (open: boolean) => void;
}

function Preview({
	doc,
	ratio = doc.aspectRatio,
	width = 320,
}: {
	doc: GradientDocument;
	ratio?: AspectRatio;
	width?: number;
}) {
	const [url, setUrl] = useState("");
	useEffect(() => {
		try {
			setUrl(previewDataUrl({ ...doc, aspectRatio: ratio }, width));
		} catch {
			setUrl("");
		}
	}, [doc, ratio, width]);
	const [x, y] = ratio.split(":").map(Number);
	return (
		<div
			className="gp-project-art"
			style={{
				aspectRatio: String(x / y),
				maxWidth: `${(x / y) * 38}dvh`,
				background: doc.field
					? `linear-gradient(135deg, ${doc.field.palette.join(",")})`
					: doc.background,
			}}
		>
			{url ? <img src={url} alt={doc.name} /> : <span>Palette preview</span>}
		</div>
	);
}

interface ComparisonProps {
	current: Snapshot;
	projects: Map<string, GradientVersion[]>;
	left: GradientVersion;
	right?: GradientVersion;
	onOpen: (version: Snapshot) => void;
}

function Comparison({
	current,
	projects,
	left,
	right,
	onOpen,
}: ComparisonProps) {
	const [ratio, setRatio] = useState(left.document.aspectRatio);
	const [choices, setChoices] = useState([left.id, right?.id ?? "current"]);
	const options = [
		{ id: "current", label: "Current artwork", value: current },
		...Array.from(projects).flatMap(([name, versions]) =>
			versions.map((value, i) => ({
				id: value.id,
				label: `${name}, version ${versions.length - i}`,
				value,
			})),
		),
	];
	return (
		<>
			<label className="gp-project-ratio">
				Comparison ratio
				<select
					className="gp-select"
					value={ratio}
					onChange={(e) => setRatio(e.target.value as AspectRatio)}
				>
					{ASPECT_RATIOS.map((item) => (
						<option key={item}>{item}</option>
					))}
				</select>
			</label>
			<div className="gp-project-comparison">
				{["Left", "Right"].map((side, index) => {
					const selection =
						options.find((opt) => opt.id === choices[index]) ?? options[0];
					return (
						<div className="gp-project-side" key={side}>
							<select
								className="gp-select"
								aria-label={`${side} version`}
								value={selection.id}
								onChange={(event) =>
									setChoices(
										choices.map((id, i) =>
											i === index ? event.target.value : id,
										),
									)
								}
							>
								{options.map(({ id, label }) => (
									<option value={id} key={id}>
										{label}
									</option>
								))}
							</select>
							<Preview
								doc={selection.value.document}
								ratio={ratio}
								width={480}
							/>
							<button
								type="button"
								className="gp-button"
								onClick={() => onOpen(selection.value)}
							>
								Open {side.toLowerCase()}
							</button>
						</div>
					);
				})}
			</div>
			<p className="gp-hint">
				The ratio only affects this preview. Each version opens at its original
				ratio.
			</p>
		</>
	);
}

function ProjectRow({
	versions,
	onOpen,
	onCompare,
	onDuplicate,
	onDelete,
}: {
	versions: GradientVersion[];
	onOpen: (snapshot: Snapshot) => void;
	onCompare: (selected: GradientVersion, other?: GradientVersion) => void;
	onDuplicate: (snapshot: Snapshot) => void;
	onDelete: (version: GradientVersion, label: string) => void;
}) {
	const [selected, setSelected] = useState(versions[0].id);
	const version = versions.find((item) => item.id === selected) ?? versions[0];
	const target =
		versions.length > 1
			? `version ${versions.length - versions.indexOf(version)} of ${version.document.name}`
			: version.document.name;
	const { document: doc } = version;
	const palette = doc.field?.palette ?? [
		doc.background,
		...doc.layers.map((l) => l.color),
	];
	return (
		<li className="gp-project-row">
			<div className="gp-project-description">
				<span
					className="gp-project-swatch"
					style={{ background: `linear-gradient(135deg,${palette.join(",")})` }}
				/>
				<div>
					<h3>{doc.name}</h3>
					<p className="gp-note">
						{version.recovered && "Recovered · "}
						{doc.aspectRatio} · {new Date(version.savedAt).toLocaleString()}
					</p>
				</div>
			</div>
			<div className="gp-project-actions">
				<select
					className="gp-select"
					aria-label={`Version of ${doc.name}`}
					value={version.id}
					onChange={(event) => setSelected(event.target.value)}
				>
					{versions.map((item, index) => (
						<option key={item.id} value={item.id}>
							Version {versions.length - index}
							{item.recovered && " (recovered)"}
						</option>
					))}
				</select>
				<button
					type="button"
					className="gp-button"
					onClick={() => onOpen(version)}
				>
					Open
				</button>
				<button
					type="button"
					className="gp-button"
					onClick={() =>
						onCompare(
							version,
							versions.find((other) => other.id !== version.id),
						)
					}
				>
					Compare
				</button>
				<button
					type="button"
					className="gp-icon-button"
					aria-label={`Duplicate ${doc.name}`}
					title="Duplicate"
					onClick={() => onDuplicate(version)}
				>
					<Copy size={16} aria-hidden="true" />
				</button>
				<button
					type="button"
					className="gp-icon-button"
					aria-label={`Delete ${target}`}
					title={versions.length > 1 ? "Delete this version" : "Delete"}
					onClick={() => onDelete(version, target)}
				>
					<Trash2 size={16} aria-hidden="true" />
				</button>
			</div>
		</li>
	);
}

export function MyGradients({
	doc,
	presetId,
	getSnapshot,
	onOpen,
	onOpenChange,
}: Props) {
	const title = useId();
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const [current, setCurrent] = useState<Snapshot | null>(null);
	const [versions, setVersions] = useState<GradientVersion[]>([]);
	const projects = useMemo(() => groupVersions(versions), [versions]);
	const [name, setName] = useState("");
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [deleted, setDeleted] = useState<{
		version: GradientVersion;
		label: string;
	} | null>(null);
	const undoDelete = useRef<HTMLButtonElement>(null);
	const isOpen = current !== null;
	useEffect(() => onOpenChange?.(isOpen), [isOpen, onOpenChange]);
	// The row and its button are gone, so offer the way back next.
	useEffect(() => {
		if (deleted) undoDelete.current?.focus();
	}, [deleted]);
	const [comparison, setComparison] = useState<{
		left: GradientVersion;
		right?: GradientVersion;
	} | null>(null);
	const [file, setFile] = useState<File | null>(null);
	const [imported, setImported] = useState<GradientDocument | null>(null);

	const show = useCallback(
		(file?: File) => {
			const snapshot = getSnapshot?.() ?? doc;
			setCurrent({ document: snapshot, presetId });
			setName(snapshot.name);
			setVersions(loadVersions());
			setComparison(null);
			setNotice("");
			setError("");
			setDeleted(null);
			setImported(null);
			setFile(file ?? null);
		},
		[doc, getSnapshot, presetId],
	);

	useEffect(() => {
		if (!current || !dialog.current) return;
		if (!dialog.current.open) dialog.current.showModal();
		dialog.current.scrollTop = 0;
	}, [current]);

	useEffect(() => {
		const dragOver = (event: DragEvent) => {
			if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
		};
		const drop = (event: DragEvent) => {
			const files = event.dataTransfer?.files;
			if (!files?.length) return;
			event.preventDefault();
			if (!dialog.current?.open && document.querySelector("dialog[open]"))
				return;
			show(files[0]);
		};
		window.addEventListener("dragover", dragOver);
		window.addEventListener("drop", drop);
		return () => {
			window.removeEventListener("dragover", dragOver);
			window.removeEventListener("drop", drop);
		};
	}, [show]);

	useEffect(() => {
		if (!file) return;
		let cancelled = false;
		const read = async () => {
			if (
				!file.name.toLowerCase().endsWith(".json") &&
				file.type !== "application/json"
			) {
				setError("Choose a JSON file exported by Gradient Generator.");
				return;
			}
			try {
				const project = parseGradient(await file.text());
				if (cancelled) return;
				if (!project) {
					setError(
						"This file is not a valid gradient. Choose JSON exported by Gradient Generator.",
					);
					return;
				}
				setImported(project);
				setName(availableName(project.name, projects));
			} catch {
				if (!cancelled)
					setError("This file could not be read. Choose another JSON file.");
			}
		};
		read();
		return () => {
			cancelled = true;
		};
	}, [file, projects]);

	const open = (snapshot: Snapshot) => {
		dialog.current?.close();
		if (snapshot !== current) onOpen(snapshot.document, snapshot.presetId);
	};

	const remove = (version: GradientVersion, label: string) => {
		setNotice("");
		if (!removeVersion(version.id)) {
			setError("Could not delete this gradient. Browser storage is disabled.");
			return;
		}
		setError("");
		setVersions(loadVersions());
		setDeleted({ version, label });
	};

	const restore = () => {
		if (!deleted) return;
		if (!restoreVersion(deleted.version)) {
			setError("Could not bring this gradient back. Browser storage is full.");
			return;
		}
		setVersions(loadVersions());
		setDeleted(null);
		setNotice(`Restored ${deleted.label}.`);
		dialog.current?.focus();
	};

	const save = (snapshot: Snapshot, projectName: string, andOpen = false) => {
		setDeleted(null);
		const next = {
			document: { ...snapshot.document, name: projectName },
			presetId: snapshot.presetId,
		};
		const saved = saveVersion(next);
		if (!saved) {
			setNotice("");
			setError(
				"Could not save this gradient. Browser storage may be full or disabled.",
			);
			return;
		}
		if (andOpen) {
			open(saved);
			return;
		}
		setVersions(loadVersions());
		setNotice(`Saved “${projectName}” in this browser.`);
		setError("");
	};

	const preview = imported ?? current?.document;
	const projectName = name.trim();
	const existing = projects.has(projectName);
	return (
		<>
			<button
				type="button"
				className="gp-button gp-project-trigger"
				aria-label="My gradients"
				title="My gradients"
				onClick={() => show()}
			>
				<FolderOpen size={16} aria-hidden="true" /> <span>My gradients</span>
			</button>
			{createPortal(
				<dialog
					ref={dialog}
					tabIndex={-1}
					className="gp-dialog gp-project-dialog"
					aria-labelledby={title}
					onClose={() => {
						setCurrent(null);
						setFile(null);
					}}
				>
					{current && preview && (
						<div className="gp-project-body">
							<header className="gp-dialog__head">
								<h2 id={title} className="gp-dialog__title">
									{file
										? "Import gradient"
										: comparison
											? "Compare gradients"
											: "My gradients"}
								</h2>
								<div className="gp-project-actions">
									{file || comparison ? (
										<button
											type="button"
											className="gp-button"
											onClick={() => show()}
										>
											Back
										</button>
									) : null}
									{!comparison && (
										<button
											type="button"
											className="gp-button"
											onClick={() => input.current?.click()}
										>
											<Upload size={15} aria-hidden="true" /> Import JSON
										</button>
									)}
									<button
										type="button"
										className="gp-icon-button"
										aria-label="Close projects"
										onClick={() => dialog.current?.close()}
									>
										<X size={18} aria-hidden="true" />
									</button>
								</div>
							</header>
							<input
								ref={input}
								hidden
								type="file"
								accept=".json,application/json"
								onChange={(event) => {
									const selected = event.target.files?.[0];
									event.target.value = "";
									if (selected) show(selected);
								}}
							/>
							{comparison ? (
								<Comparison
									current={current}
									projects={projects}
									{...comparison}
									onOpen={open}
								/>
							) : (
								<>
									<p className="gp-hint">
										{file
											? file.name
											: "Save in this browser or drop an exported JSON file anywhere in the studio."}
									</p>
									{!file || imported ? (
										<form
											className="gp-project-save"
											onSubmit={(event) => {
												event.preventDefault();
												if (!projectName || (file && existing)) return;
												save(
													imported
														? { document: imported, presetId: null }
														: current,
													projectName,
													!!imported,
												);
											}}
										>
											<Preview doc={preview} />
											<div>
												<label className="gp-label">
													Project name
													<input
														className="gp-input"
														value={name}
														onChange={(event) => setName(event.target.value)}
														required
														maxLength={60}
													/>
												</label>
												<p className="gp-note">
													{file && existing
														? "Choose an unused project name."
														: existing
															? "Save a new version and keep the previous ones."
															: `${preview.aspectRatio} · New local project`}
												</p>
											</div>
											<button
												type="submit"
												className="gp-button gp-button--primary"
												disabled={!projectName || (!!file && existing)}
											>
												{file
													? "Save and open"
													: existing
														? "Save version"
														: "Save gradient"}
											</button>
										</form>
									) : (
										!error && <p role="status">Reading gradient…</p>
									)}
									{error && (
										<p className="gp-project-error" role="alert">
											{error}
										</p>
									)}
									{notice && (
										<p role="status" className="gp-note">
											{notice}
										</p>
									)}
									{deleted && (
										<div className="gp-project-deleted">
											<p role="status">Deleted {deleted.label}.</p>
											<button
												ref={undoDelete}
												type="button"
												className="gp-button"
												onClick={restore}
											>
												Undo delete
											</button>
										</div>
									)}
									{!file && (
										<>
											<h3 className="gp-overline">
												Saved projects ({projects.size})
											</h3>
											{projects.size === 0 ? (
												<p className="gp-empty">
													Save your first gradient above. Use the same name to
													keep a new version.
												</p>
											) : (
												<ul className="gp-project-list">
													{Array.from(projects.values()).map((items) => (
														<ProjectRow
															key={items[0].id}
															versions={items}
															onOpen={open}
															onDuplicate={(snapshot) =>
																save(
																	snapshot,
																	availableName(
																		snapshot.document.name,
																		projects,
																		true,
																	),
																)
															}
															onDelete={remove}
															onCompare={(left, right) => {
																setComparison({ left, right });
																dialog.current?.scrollTo(0, 0);
															}}
														/>
													))}
												</ul>
											)}
										</>
									)}
								</>
							)}
						</div>
					)}
				</dialog>,
				document.body,
			)}
		</>
	);
}
