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

// Elapsed time shown while prompting.
function PromptTimer(element) {
	'use strict';
	var seconds = 0,
		interval = null;

	function show() {
		element.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(function(part) {
			return String(part).padStart(2, "0");
		}).join(":");
	}

	this.start = function() {
		if (interval === null)
			interval = setInterval(function() {
				seconds++;
				show();
			}, 1000);
	};
	this.stop = function() {
		clearInterval(interval);
		interval = null;
	};
	this.reset = function() {
		this.stop();
		seconds = 0;
		show();
	};
	show();
}
