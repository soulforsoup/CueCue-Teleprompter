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

// Other sites can't embed the editor, to trick people into clicking on it. The header that
// prevents this can't be set on GitHub Pages, and browsers ignore it inside of a page.
if (window.top !== window.self)
	document.documentElement.style.display = "none";


// Light or dark interface. Loaded before the page is drawn, so that it doesn't flash.
var appearance = (function() {
	'use strict';

	var KEY = "IFTeleprompterAppearance",
		system = window.matchMedia("(prefers-color-scheme: dark)"),
		touch = window.matchMedia("(pointer: coarse)"),
		// The same condition as in css/app.css.
		phone = window.matchMedia("(max-width: 760px), (max-height: 500px) and (pointer: coarse)");

	function get() {
		var choice = localStorage.getItem(KEY);
		return choice === "light" || choice === "dark" ? choice : "auto";
	}

	function isDark() {
		return get() === "dark" || get() === "auto" && system.matches;
	}

	function apply() {
		document.documentElement.dataset.theme = isDark() ? "dark" : "light";
		// The text editor's own style sheet.
		document.querySelectorAll('link[href*="/skins/ui/oxide"]').forEach(function(link) {
			var href = link.getAttribute("href").replace(/oxide(-dark)?\//, isDark() ? "oxide-dark/" : "oxide/");
			if (href !== link.getAttribute("href"))
				link.setAttribute("href", href);
		});
	}

	system.addEventListener("change", apply);
	apply();

	return {
		get: get,
		isDark: isDark,
		isTouch: function() {
			return touch.matches;
		},
		isPhone: function() {
			return phone.matches;
		},
		apply: apply,
		set: function(choice) {
			try {
				localStorage.setItem(KEY, choice);
			} catch (err) {}
			apply();
		}
	};
}());
