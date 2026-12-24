import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { findColors } from "@/lib/gradients/brand";
import "./brand.css";

interface BrandColorsProps {
	colors: string[];
	onChange: (colors: string[]) => void;
}

/** Show the whole gallery in the visitor's own colours. */
export function BrandColors({ colors, onChange }: BrandColorsProps) {
	const id = useId();
	const saved = colors.join(" ");
	const [text, setText] = useState(saved);
	const [error, setError] = useState(false);
	useEffect(() => setText(saved), [saved]);

	const apply = (value: string) => {
		const next = findColors(value);
		if (!next.length && value.trim()) {
			setError(true);
			return;
		}
		setError(false);
		setText(next.join(" "));
		if (next.join(" ") !== saved) onChange(next);
	};

	return (
		<div className="gp-brandbar">
			<div className="gp-brandbar__field" data-active={saved ? "" : undefined}>
				<label htmlFor={id}>{saved ? "In your colours" : "Your colours"}</label>
				{saved && (
					<span className="gp-brandbar__dots" aria-hidden="true">
						{colors.map((hex) => (
							<span key={hex} style={{ background: hex }} />
						))}
					</span>
				)}
				<input
					id={id}
					value={text}
					placeholder="Paste HEX codes"
					title="Paste your HEX colours to see every preset in them"
					autoComplete="off"
					autoCapitalize="none"
					enterKeyHint="done"
					spellCheck={false}
					aria-invalid={error}
					aria-describedby={error ? `${id}-error` : undefined}
					onChange={(event) => {
						setText(event.target.value);
						setError(false);
					}}
					onPaste={(event) => {
						// Accept codes buried in brand notes, and apply them straight away.
						const pasted = event.clipboardData.getData("text");
						if (!findColors(pasted).length) return;
						event.preventDefault();
						const { value, selectionStart, selectionEnd } = event.currentTarget;
						apply(
							`${value.slice(0, selectionStart ?? 0)} ${pasted} ${value.slice(selectionEnd ?? 0)}`,
						);
					}}
					onKeyDown={(event) => {
						if (event.key === "Enter") apply(text);
					}}
					onBlur={() => apply(text)}
				/>
				{(saved || text) && (
					<button
						type="button"
						className="gp-search__clear"
						aria-label="Show original colours"
						title="Show original colours"
						onClick={() => {
							setText("");
							setError(false);
							if (saved) onChange([]);
						}}
					>
						<X size={13} aria-hidden="true" />
					</button>
				)}
			</div>
			{error && (
				<p id={`${id}-error`} className="gp-note" role="alert">
					Use HEX colours such as #36c or #3366cc.
				</p>
			)}
		</div>
	);
}
