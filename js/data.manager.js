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

// Settings and data kept in this browser, shared by the editor and the prompter.
var debug = false;

var dataManager = {
	getItem: function(key) {
		return localStorage.getItem(key);
	},
	// Like getItem, for values stored as JSON. Returns null if missing or unreadable.
	getJSON: function(key) {
		try {
			return JSON.parse(localStorage.getItem(key));
		} catch (err) {
			return null;
		}
	},
	setItem: function(key, item) {
		localStorage.setItem(key, item);
	},
	removeItem: function(key) {
		localStorage.removeItem(key);
	},
	clearAll: function() {
		// Other apps hosted on the same domain share this storage, so only remove our own data.
		Object.keys(localStorage).forEach(function(key) {
			if (key.indexOf("IFTeleprompter") === 0)
				localStorage.removeItem(key);
		});
	}
};
