import { Keyboard, X } from "lucide-react";
import { type RefObject, useId } from "react";
import { IconButton } from "./controls";
import "./shortcuts.css";

const SHORTCUTS = [
	["Play or pause motion", "Space"],
	["Shuffle colours", "S"],
	["Remix colours and composition", "R"],
	["Clean preview", "F"],
	["Export", "E"],
	["Copy link", "L"],
	["Show this list", "?"],
];

interface ShortcutsProps {
	dialogRef: RefObject<HTMLDialogElement | null>;
	enabled: boolean;
	onEnabledChange: (enabled: boolean) => void;
}

/** Single keys can be turned off for speech input and switch users. */
export function Shortcuts({
	dialogRef,
	enabled,
	onEnabledChange,
}: ShortcutsProps) {
	const title = useId();
	return (
		<>
			<IconButton
				className="gp-shortcuts-trigger"
				label="Keyboard shortcuts"
				shortcut="?"
				onClick={() => dialogRef.current?.showModal()}
			>
				<Keyboard size={17} aria-hidden="true" />
			</IconButton>
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes the native dialog. */}
			<dialog
				ref={dialogRef}
				className="gp-dialog gp-shortcuts"
				aria-labelledby={title}
				onClick={(event) => {
					if (event.target === event.currentTarget) event.currentTarget.close();
				}}
			>
				<div className="gp-dialog__body">
					<header className="gp-dialog__head">
						<h2 id={title} className="gp-dialog__title">
							Keyboard shortcuts
						</h2>
						<button
							type="button"
							className="gp-icon-button"
							aria-label="Close shortcuts"
							onClick={() => dialogRef.current?.close()}
						>
							<X size={18} aria-hidden="true" />
						</button>
					</header>
					<dl data-off={enabled ? undefined : ""}>
						{SHORTCUTS.map(([action, key]) => (
							<div key={key}>
								<dt>{action}</dt>
								<dd>
									<kbd>{key}</kbd>
								</dd>
							</div>
						))}
					</dl>
					<dl>
						<div>
							<dt>Undo, redo</dt>
							<dd>
								<kbd>⌘Z</kbd> <kbd>⇧⌘Z</kbd>
							</dd>
						</div>
					</dl>
					<label className="gp-shortcuts__toggle">
						<input
							type="checkbox"
							checked={enabled}
							onChange={(event) => onEnabledChange(event.target.checked)}
						/>
						Use single-key shortcuts
					</label>
				</div>
			</dialog>
		</>
	);
}
