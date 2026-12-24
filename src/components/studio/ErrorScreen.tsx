import { Component, type ReactNode } from "react";
import { codeBlob, saveExport } from "@/lib/gradients";
import { loadDraft, setDraftAside } from "./storage";

/** Catches a crash anywhere in the studio and offers the work back. */
export class ErrorScreen extends Component<
	{ children: ReactNode },
	{ failed: boolean }
> {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	render() {
		if (!this.state.failed) return this.props.children;
		const draft = loadDraft()?.document;
		return (
			<main className="gp-crash">
				<h1>The studio stopped working</h1>
				<p>
					{draft
						? "Your last saved draft is safe in this browser. Reload to carry on from it."
						: "Reload the page to carry on."}
				</p>
				<div className="gp-crash__actions">
					<button
						type="button"
						className="gp-button gp-button--primary"
						onClick={() => window.location.reload()}
					>
						Reload
					</button>
					{draft && (
						<>
							<button
								type="button"
								className="gp-button"
								onClick={() =>
									saveExport(
										codeBlob("json", JSON.stringify(draft, null, 2)),
										"gradient-draft.json",
									)
								}
							>
								Download draft
							</button>
							<button
								type="button"
								className="gp-button"
								onClick={() => {
									if (setDraftAside()) window.location.reload();
								}}
							>
								Start with a new gradient
							</button>
						</>
					)}
				</div>
				{draft && (
					<p className="gp-note">
						If reloading brings you back here, start with a new gradient. Your
						draft moves to My gradients.
					</p>
				)}
			</main>
		);
	}
}
