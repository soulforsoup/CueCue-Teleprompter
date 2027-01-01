/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors
	Modified for CueCue since December 2026: see CHANGELOG.txt

	This file is part of Imaginary Teleprompter.

	Imaginary Teleprompter is free software: you can redistribute it and/or modify
	it under the terms of the GNU General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Imaginary Teleprompter is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU General Public License for more details.

	You should have received a copy of the GNU General Public License
	along with Imaginary Teleprompter.  If not, see <https://www.gnu.org/licenses/>.
*/

// Service worker: keeps the site working without internet.
"use strict";

var CACHE = "teleprompter",
	FILES = [
		"./",
		"index.html",
		"teleprompter.html",
		"blank.html",
		"credits.html",
		"favicon.ico",
		"manifest.webmanifest",
		"LICENSE",
		"css/app.css",
		"css/prompt.css",
		"css/reset.css",
		"css/teleprompter.css",
		"js/appearance.js",
		"js/data.manager.js",
		"js/editor.js",
		"js/voice-assets.js",
		"js/voice.js",
		"js/voice.motion.js",
		"js/prompt.timer.js",
		"js/script.editor.js",
		"js/script.manager.js",
		"js/teleprompter-themes.js",
		"js/teleprompter.js",
		"js/version.store.js",
		"img/arecibo-sky.jpg",
		"img/icon-192.png",
		"img/icon-512.png",
		"img/icon-maskable.png",
		"img/icon.svg",
		"katex/katex.min.js",
		"mammoth/mammoth.browser.min.js",
		"tinymce/tinymce.min.js",
		"tinymce/skins/ui/oxide-dark/content.inline.min.css",
		"tinymce/skins/ui/oxide-dark/skin.min.css",
		"tinymce/skins/ui/oxide/content.inline.min.css",
		"tinymce/skins/ui/oxide/skin.min.css",
		"tinymce/themes/silver/theme.min.js",
		"tinymce/icons/default/icons.min.js",
		"tinymce/models/dom/model.min.js",
		"tinymce/plugins/charmap/plugin.min.js",
		"tinymce/plugins/directionality/plugin.min.js",
		"tinymce/plugins/code/plugin.min.js",
		"tinymce/plugins/media/plugin.min.js",
		"tinymce/plugins/image/plugin.min.js",
		"tinymce/plugins/searchreplace/plugin.min.js",
		"tinymce/plugins/lists/plugin.min.js",
		"tinymce/plugins/wordcount/plugin.min.js",
		"tinymce/plugins/table/plugin.min.js"
	];

self.addEventListener("install", function(event) {
	event.waitUntil(caches.open(CACHE).then(function(cache) {
		// One missing file shouldn't leave the rest out.
		return Promise.allSettled(FILES.map(function(file) {
			return cache.add(new Request(file, { cache: "reload" }));
		}));
	}).then(function() {
		return self.skipWaiting();
	}));
});

self.addEventListener("activate", function(event) {
	event.waitUntil(self.clients.claim());
});

// The network goes first, so that nobody gets stuck with an old version. "no-cache" asks the
// server whether each file changed: GitHub Pages lets browsers reuse them for 10 minutes, and
// right after an update that would mix old files with new ones.
self.addEventListener("fetch", function(event) {
	var request = event.request;
	if (request.method !== "GET" || new URL(request.url).origin !== location.origin)
		return;
	// Voice assets are installed explicitly and verified by the editor. Never
	// include them in the ordinary network-first cache or bypass cancellation.
	if (request.url.startsWith(new URL("voice/", self.registration.scope).href)) {
		if (request.cache !== "no-store")
			event.respondWith(caches.open("cuecue-voice-en").then(cache =>
				cache.match(request)).then(hit => hit || fetch(request)));
		return;
	}
	event.respondWith(fetch(request, { cache: "no-cache" }).then(function(response) {
		if (response.status === 200) {
			var copy = response.clone();
			event.waitUntil(caches.open(CACHE).then(function(cache) {
				return cache.put(request, copy);
			}));
		}
		return response;
	}).catch(function() {
		return caches.match(request, { ignoreSearch: true }).then(function(cached) {
			return cached || Response.error();
		});
	}));
});
