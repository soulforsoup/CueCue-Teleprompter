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

// Colour styles for the editor and the prompter: the built-in ones and the user's own.
var themes = (function() {
	'use strict';

	var KEY = "IFTeleprompterStyles",
		DEFAULT_ID = "2";

	// The ids match the positions older versions stored in the settings.
	var BUILT_IN = [
		{ id: "0", name: "Azure Light", background: "#000000", color: "#229FFF", overlay: "#202020" },
		{ id: "1", name: "Blackboard", background: "#272822", color: "#FFFFFF", overlay: "#000000" },
		{ id: "2", name: "Classic Yellow", background: "#000000", color: "#FFFF00", overlay: "#000000" },
		{ id: "3", name: "Dark Matter", background: "#222222", color: "#FFFFFF", overlay: "#000000" },
		{ id: "4", name: "Whiteboard", background: "#FFFFFF", color: "#272822", overlay: "#CCCCCC" }
	];

	function custom() {
		var stored = dataManager.getJSON(KEY);
		return Array.isArray(stored) ? stored : [];
	}

	function list() {
		return BUILT_IN.concat(custom());
	}

	function get(id) {
		function find(wanted) {
			return list().find(function(theme) {
				return theme.id === String(wanted);
			});
		}
		return find(id) || find(DEFAULT_ID);
	}

	// Adds the style, or replaces the one with the same id. Throws if it can't be stored.
	function save(theme) {
		var styles = custom(),
			index = styles.findIndex(function(item) {
				return item.id === theme.id;
			});
		if (index === -1)
			styles.push(theme);
		else
			styles[index] = theme;
		dataManager.setItem(KEY, JSON.stringify(styles));
	}

	function remove(id) {
		dataManager.setItem(KEY, JSON.stringify(custom().filter(function(theme) {
			return theme.id !== id;
		})));
	}

	// Applies a style to an element, and to the shading around the focus area inside it.
	function apply(id, container) {
		var theme = get(id);
		container.style.background = theme.background;
		container.style.color = theme.color;
		container.querySelectorAll(".overlayBg").forEach(function(shade) {
			shade.style.background = theme.overlay;
		});
	}

	return {
		DEFAULT_ID: DEFAULT_ID,
		list: list,
		get: get,
		save: save,
		remove: remove,
		apply: apply,
		isCustom: function(id) {
			return custom().some(function(theme) {
				return theme.id === id;
			});
		}
	};
}());
