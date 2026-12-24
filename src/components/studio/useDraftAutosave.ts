import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { GradientDocument } from "@/lib/gradients";
import { createDraftWriter } from "./storage";

export function useDraftAutosave(
	doc: GradientDocument,
	presetId: string | null,
	/** Someone else's artwork is open and unedited, so leave the draft alone. */
	viewingShared = false,
) {
	const [write] = useState(() =>
		createDraftWriter({ document: doc, presetId }),
	);
	const warned = useRef(false);
	const replacesDraft = useRef(viewingShared);
	useEffect(() => {
		if (viewingShared) return;
		const persist = () => {
			const result = write({ document: doc, presetId });
			if (result === "failed" && !warned.current) {
				warned.current = true;
				toast.warning("Drafts can't be saved in this browser", {
					description: "Storage is full or disabled. Export to keep your work.",
				});
			} else if (result === "conflict") {
				if (replacesDraft.current) {
					toast("Your earlier draft is safe", {
						description: "Find it in My gradients.",
					});
				} else {
					toast("Both drafts saved", {
						description: "Find the other tab's version in My gradients.",
					});
				}
			}
			if (result !== "unchanged") replacesDraft.current = false;
		};
		const flushWhenHidden = () => {
			if (document.visibilityState === "hidden") persist();
		};
		const timer = window.setTimeout(persist, 450);
		window.addEventListener("pagehide", persist);
		document.addEventListener("visibilitychange", flushWhenHidden);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("pagehide", persist);
			document.removeEventListener("visibilitychange", flushWhenHidden);
		};
	}, [write, doc, presetId, viewingShared]);
}
