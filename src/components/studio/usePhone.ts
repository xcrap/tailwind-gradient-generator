import { useSyncExternalStore } from "react";

/** Matches the phone layout in phone.css. */
const query = "(max-width: 760px) and (min-height: 521px)";

const subscribe = (notify: () => void) => {
	const media = window.matchMedia(query);
	media.addEventListener("change", notify);
	return () => media.removeEventListener("change", notify);
};

export const usePhone = () =>
	useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
