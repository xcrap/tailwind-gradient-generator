export function formatSize(bytes: number) {
	if (bytes < 1000) return `${bytes} B`;
	return bytes >= 1000000
		? `${(bytes / 1000000).toFixed(2)} MB`
		: `${(bytes / 1000).toFixed(1)} kB`;
}
