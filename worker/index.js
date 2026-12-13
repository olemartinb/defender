// Serves the game. Hashed files under /assets/ are cached for a year; the page itself is always fresh.
import files from "./generated/files.js";

const decoded = new Map();
const bytes = (path) => {
	if (!decoded.has(path)) decoded.set(path, Uint8Array.from(atob(files[path].body), (c) => c.charCodeAt(0)));
	return decoded.get(path);
};

export default {
	async fetch(request) {
		const url = new URL(request.url);
		let path = url.pathname;
		if (path === "/" || !files[path]) path = path.startsWith("/assets/") ? path : "/index.html";
		const f = files[path];
		if (!f) return new Response("Not found", { status: 404 });
		const cache = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
		return new Response(bytes(path), { headers: { "content-type": f.type, "cache-control": cache, "x-content-type-options": "nosniff" } });
	},
};
