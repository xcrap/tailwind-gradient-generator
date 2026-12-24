import { Download, Film, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	encodeLoop,
	exportFileName,
	type GradientDocument,
	type Movement,
	saveExport,
} from "@/lib/gradients";
import { formatSize } from "./format";

interface Props {
	doc: GradientDocument;
	width: number;
	height: number;
	seconds: number;
	movement: Movement;
	/** Hands the finished video to the preview, or null while there is none. */
	onVideo: (url: string | null) => void;
}

/** Makes the video, then offers it. Remount it to start over with new options. */
export function LoopVideo({
	doc,
	width,
	height,
	seconds,
	movement,
	onVideo,
}: Props) {
	const [progress, setProgress] = useState<number | null>(null);
	const [file, setFile] = useState<Blob | null>(null);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const task = useRef<AbortController | null>(null);
	useEffect(() => () => task.current?.abort(), []);
	useEffect(() => {
		if (!file) return;
		const url = URL.createObjectURL(file);
		onVideo(url);
		return () => {
			onVideo(null);
			URL.revokeObjectURL(url);
		};
	}, [file, onVideo]);

	const make = async () => {
		const current = new AbortController();
		task.current = current;
		setError("");
		setNotice("");
		setProgress(0);
		try {
			const video = await encodeLoop(doc, {
				width,
				height,
				seconds,
				movement,
				signal: current.signal,
				onProgress: (done) => setProgress(Math.floor(done * 100)),
			});
			if (current.signal.aborted) return;
			setFile(video);
			setNotice("Video ready.");
		} catch (failure) {
			if (current.signal.aborted) return;
			setError(
				failure instanceof Error ? failure.message : "The video failed.",
			);
		} finally {
			if (task.current === current) setProgress(null);
		}
	};
	const cancel = () => {
		task.current?.abort();
		task.current = null;
		setProgress(null);
	};
	const working = progress !== null;
	return (
		<footer className="gp-dialog__foot">
			{error && (
				<p className="gp-export__error" role="alert">
					{error}
				</p>
			)}
			<span role="status" className="sr-only">
				{notice}
			</span>
			{working ? (
				<progress
					className="gp-export__progress"
					aria-label="Making video"
					max={100}
					value={progress}
				/>
			) : (
				<span className="gp-dialog__meta">
					{seconds} s · {width} × {height}
					{file && ` · ${formatSize(file.size)}`}
				</span>
			)}
			<div className="gp-dialog__actions">
				{working ? (
					<button type="button" className="gp-button" onClick={cancel}>
						<X size={15} aria-hidden="true" /> Cancel at {progress}%
					</button>
				) : file ? (
					<button
						type="button"
						className="gp-button gp-button--primary"
						onClick={() => {
							const name = exportFileName(doc, "mp4");
							saveExport(file, name);
							setNotice(`Download started for ${name}.`);
						}}
					>
						<Download size={15} aria-hidden="true" /> Download MP4
					</button>
				) : (
					<button
						type="button"
						className="gp-button gp-button--primary"
						onClick={make}
					>
						<Film size={15} aria-hidden="true" /> Make video
					</button>
				)}
			</div>
		</footer>
	);
}
