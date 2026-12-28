/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors
	Modified for CueCue since December 2026: see CHANGELOG.txt

	This file is part of Imaginary Teleprompter, free software under the
	GNU General Public License, version 3 or (at your option) any later version.
	See the LICENSE file for details.
*/

// Rich text editor (TinyMCE) set-up. Everything that knows about TinyMCE lives here.
var scriptEditor = (function() {
    'use strict';

    // Keys the prompter already uses, which therefore can't be marker shortcuts.
    var RESERVED_KEYS = ['w', 'a', 's', 'd', '.', ' '];

    function escapeHTML(text) {
        return String(text).replace(/[&<>"']/g, function(c) {
            return '&#' + c.charCodeAt(0) + ';';
        });
    }

    // Scrolls to the text cursor, or to a word that was searched.
    function showInEditor(editor, el) {
        var box = editor.getBody().parentElement,
            view = box.getBoundingClientRect(),
            rect = el.getBoundingClientRect(),
            isMatch = el.classList.contains("mce-match-marker"),
            dialog = isMatch && document.querySelector(".tox-dialog"),
            // The search dialog covers part of the script.
            top = dialog ? Math.max(view.top, dialog.getBoundingClientRect().bottom) : view.top,
            margin = Math.min(rect.height / 2, 30);
        // Unless it leaves no room, like on phones.
        if (view.bottom - top < rect.height * 1.5)
            top = view.top;
        if (rect.top >= top + margin && rect.bottom <= view.bottom - margin)
            return;
        if (isMatch)
            box.scrollTop += (rect.top + rect.bottom) / 2 - (top + view.bottom) / 2;
        else if (rect.top < top + margin)
            box.scrollTop += rect.top - top - margin;
        else
            box.scrollTop += rect.bottom - view.bottom + margin;
    }

    // The number of characters, without spaces, before the line at the top of the view.
    // The prompter begins there.
    function getStart(body) {
        var top = body.parentElement.getBoundingClientRect().top,
            walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT),
            range = document.createRange(),
            count = 0,
            node, low, high, middle, probe, rect;
        // Lines with more than a half in view.
        function isInView(rect) {
            return (rect.top + rect.bottom) / 2 > top;
        }
        function countUntil(end) {
            return node.data.slice(0, end).replace(/[\s\uFEFF]/g, "").length;
        }
        if (body.parentElement.scrollTop <= 0)
            return 0;
        while ((node = walker.nextNode())) {
            range.selectNodeContents(node);
            rect = range.getBoundingClientRect();
            if (rect.height && rect.bottom > top) {
                low = 0;
                high = node.length;
                while (low < high) {
                    middle = (low + high) >> 1;
                    // Spaces where a line wraps may not have a size. The next character tells.
                    probe = middle;
                    do {
                        range.setStart(node, probe);
                        range.setEnd(node, probe + 1);
                        rect = range.getBoundingClientRect();
                    } while (!rect.height && ++probe < high);
                    if (probe === high || isInView(rect))
                        high = middle;
                    else
                        low = probe + 1;
                }
                if (low < node.length)
                    return count + countUntil(low);
            }
            count += countUntil(node.length);
        }
        return count;
    }

    // Scripts written with the previous editor (CKEditor 4) were stored with its
    // internal wrappers and attributes. Turn those back into plain HTML.
    function cleanLegacyHTML(html) {
        if (!html || !/cke|<a\b/i.test(html))
            return html || "";
        var body = new DOMParser().parseFromString(html, "text/html").body;
        // Placeholders that stand for a real element, such as anchors.
        body.querySelectorAll("[data-cke-realelement]").forEach(function(el) {
            var holder = document.createElement("template");
            try {
                holder.innerHTML = decodeURIComponent(el.getAttribute("data-cke-realelement"));
            } catch (err) {}
            el.replaceWith(holder.content);
        });
        body.querySelectorAll(".cke_widget_drag_handler_container, .cke_image_resizer, [data-cke-bogus], [data-cke-temp], [data-cke-hidden-sel]").forEach(function(el) {
            el.remove();
        });
        body.querySelectorAll(".cke_widget_wrapper, .cke_image_resizer_wrapper").forEach(function(el) {
            el.replaceWith.apply(el, Array.from(el.childNodes));
        });
        body.querySelectorAll("*").forEach(function(el) {
            var hadCKE = false;
            Array.from(el.attributes).forEach(function(attr) {
                if (attr.name.indexOf("data-cke") === 0) {
                    hadCKE = true;
                    el.removeAttribute(attr.name);
                }
            });
            Array.from(el.classList).forEach(function(name) {
                if (name.indexOf("cke_") === 0) {
                    hadCKE = true;
                    el.classList.remove(name);
                }
            });
            if (hadCKE)
                el.removeAttribute("contenteditable");
            if (el.getAttribute("class") === "")
                el.removeAttribute("class");
            // Anchors are now called markers.
            if (el.tagName === "A" && !el.hasAttribute("href")) {
                if (!el.id && el.getAttribute("name"))
                    el.id = el.getAttribute("name");
                el.classList.add("marker");
            }
        });
        return body.innerHTML;
    }

    // Text pasted or written with <br> looks like separate lines, but to the browser it's one
    // paragraph. Make each line a paragraph, so that break spacing applies to it.
    function splitBreaks(root) {
        root.querySelectorAll("p").forEach(function(paragraph) {
            var breaks = Array.from(paragraph.querySelectorAll("br"));
            breaks.forEach(function(br) {
                var range = document.createRange(),
                    rest;
                range.setStartAfter(br);
                range.setEndAfter(paragraph.lastChild);
                rest = range.cloneContents();
                // A break at the very end only holds the line open.
                if (!rest.textContent && !rest.querySelector("br, img, math, iframe, video"))
                    return;
                var next = paragraph.cloneNode(false);
                next.removeAttribute("id");
                next.appendChild(range.extractContents());
                // Splitting a marker in two must not repeat its key.
                next.querySelectorAll("a.marker[id]").forEach(function(marker) {
                    if (Array.from(paragraph.querySelectorAll("a.marker")).some(function(el) { return el.id === marker.id; })) {
                        marker.removeAttribute("id");
                        marker.removeAttribute("name");
                    }
                });
                paragraph.after(next);
                br.remove();
                if (!paragraph.textContent && !paragraph.querySelector("br, img, math, iframe, video"))
                    paragraph.replaceChildren(document.createElement("br"));
                paragraph = next;
            });
        });
    }

    // LaTeX to MathML, which browsers display natively. Nothing is sent to a server.
    function renderEquation(latex, ownLine) {
        var holder = document.createElement("div");
        holder.innerHTML = katex.renderToString(latex, {
            output: "mathml",
            displayMode: ownLine,
            throwOnError: true
        });
        holder.querySelectorAll("annotation").forEach(function(el) {
            el.remove();
        });
        // Only needed next to an annotation.
        holder.querySelectorAll("semantics").forEach(function(el) {
            el.replaceWith.apply(el, Array.from(el.childNodes));
        });
        return holder.querySelector("math").outerHTML;
    }

    function openEquationDialog(editor) {
        var current = editor.dom.getParent(editor.selection.getNode(), "span.equation"),
            previewID = "equation-preview";

        function preview(data) {
            var box = document.getElementById(previewID);
            if (!box)
                return false;
            box.classList.remove("equation-error");
            if (!data.latex.trim()) {
                box.textContent = "Your equation will appear here.";
                return false;
            }
            try {
                box.innerHTML = renderEquation(data.latex, data.ownLine);
                return true;
            } catch (err) {
                box.classList.add("equation-error");
                box.textContent = err.message.replace(/^KaTeX parse error: /, "");
                return false;
            }
        }

        var initial = {
            latex: current ? current.getAttribute("data-latex") : "",
            ownLine: current ? !!current.querySelector("math[display=block]") : false
        };
        editor.windowManager.open({
            title: current ? "Edit equation" : "Insert equation",
            body: {
                type: "panel",
                items: [
                    { type: "textarea", name: "latex", label: "LaTeX", placeholder: "\\frac{a}{b} + \\sqrt{x^2}" },
                    { type: "checkbox", name: "ownLine", label: "Show on its own line" },
                    { type: "htmlpanel", html: '<div id="' + previewID + '" role="status"></div>' }
                ]
            },
            initialData: initial,
            buttons: [
                { type: "cancel", text: "Cancel" },
                { type: "submit", text: current ? "Update" : "Insert", buttonType: "primary" }
            ],
            onChange: function(api) {
                preview(api.getData());
            },
            onSubmit: function(api) {
                var data = api.getData();
                if (!preview(data))
                    return;
                var html = '<span class="equation" contenteditable="false" data-latex="' + escapeHTML(data.latex) + '">' +
                    renderEquation(data.latex, data.ownLine) + '</span>';
                api.close();
                editor.undoManager.transact(function() {
                    if (current)
                        editor.dom.setOuterHTML(current, html);
                    else
                        editor.insertContent(html + "&nbsp;");
                });
                editor.nodeChanged();
            }
        });
        preview(initial);
    }

    function openMarkerDialog(editor) {
        var current = editor.dom.getParent(editor.selection.getNode(), "a.marker");
        if (!current && (editor.selection.isCollapsed() || editor.selection.getSelectedBlocks().length > 1)) {
            editor.notificationManager.open({
                text: "First select the words you want to jump to, within one paragraph.",
                type: "info",
                timeout: 5000
            });
            return;
        }
        var buttons = [
            { type: "cancel", text: "Cancel" },
            { type: "submit", text: current ? "Update" : "Add marker", buttonType: "primary" }
        ];
        if (current)
            buttons.unshift({ type: "custom", name: "remove", text: "Remove marker" });
        editor.windowManager.open({
            title: current ? "Edit marker" : "Add marker",
            body: {
                type: "panel",
                items: [
                    { type: "input", name: "key", label: "Shortcut key (optional)" },
                    { type: "htmlpanel", html: "<p>Press this key while prompting to jump here. Without one, you can still reach the marker with Home and End.</p>" }
                ]
            },
            initialData: { key: current ? current.id : "" },
            buttons: buttons,
            onAction: function(api, details) {
                if (details.name !== "remove")
                    return;
                api.close();
                editor.undoManager.transact(function() {
                    editor.dom.remove(current, true);
                });
            },
            onSubmit: function(api) {
                var key = api.getData().key.trim().toLowerCase();
                if (key.length > 1 || RESERVED_KEYS.indexOf(key) !== -1) {
                    editor.windowManager.alert(key.length > 1 ?
                        "The shortcut must be a single key." :
                        "The prompter already uses that key. Please choose another one.");
                    return;
                }
                api.close();
                editor.undoManager.transact(function() {
                    // A key can only lead to one place.
                    if (key)
                        editor.dom.select("a.marker").forEach(function(el) {
                            if (el.id === key)
                                editor.dom.setAttribs(el, { id: null, name: null });
                        });
                    if (current)
                        editor.dom.setAttribs(current, { id: key || null, name: key || null });
                    else
                        editor.selection.setContent('<a class="marker"' +
                            (key ? ' id="' + escapeHTML(key) + '" name="' + escapeHTML(key) + '"' : "") + ">" +
                            editor.selection.getContent() + "</a>");
                });
            }
        });
    }

    function changeCase(editor, convert) {
        if (editor.selection.isCollapsed())
            return;
        var holder = document.createElement("template");
        holder.innerHTML = editor.selection.getContent();
        var walker = document.createTreeWalker(holder.content, NodeFilter.SHOW_TEXT);
        while (walker.nextNode())
            if (!walker.currentNode.parentNode.closest || !walker.currentNode.parentNode.closest("math"))
                walker.currentNode.nodeValue = convert(walker.currentNode.nodeValue);
        editor.undoManager.transact(function() {
            editor.selection.setContent(holder.innerHTML);
        });
    }

    function pickImage(callback) {
        var input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.onchange = function() {
            var file = input.files[0];
            if (!file)
                return;
            var reader = new FileReader();
            reader.onload = function() {
                callback(reader.result, { alt: file.name });
            };
            reader.readAsDataURL(file);
        };
        input.click();
    }

    function ems(from, to) {
        var list = [];
        for (var i = from; i <= to; i++)
            list.push((i / 10) + "em");
        return list.join(" ");
    }

    function create(options) {
        return tinymce.init({
            selector: "#prompt",
            license_key: "gpl",
            inline: true,
            skin: appearance.isDark() ? "oxide-dark" : "oxide",
            fixed_toolbar_container: "#toolbar",
            toolbar_persist: true,
            menubar: false,
            promotion: false,
            contextmenu: false, // Keep the browser's own menu, with its spelling suggestions.
            browser_spellcheck: true,
            // On phones, one row that scrolls sideways leaves room for the script.
            toolbar_mode: appearance.isPhone() ? "scrolling" : "floating",
            plugins: "charmap code directionality image lists media searchreplace table wordcount",
            // By how often they're needed: those that don't fit go behind a "..." button.
            toolbar: "undo redo | bold italic underline | fontsize forecolor backcolor scriptspacing | marker equation image | " +
                "alignleft aligncenter alignright | bullist numlist | blocks fontfamily lettercase | strikethrough superscript subscript removeformat | " +
                "outdent indent alignjustify ltr rtl | media table hr charmap | searchreplace code scriptfullscreen",
            // Relative sizes, so that every prompter shows the script alike.
            font_size_formats: ems(7, 30),
            // Spacing is a setting of the whole script, and every line break starts a paragraph.
            invalid_styles: "line-height",
            newline_behavior: "block",
            table_default_attributes: { border: "0" },
            table_default_styles: { width: "100%", "border-collapse": "collapse" },
            image_dimensions: false,
            paste_data_images: true,
            automatic_uploads: false,
            file_picker_types: "image",
            file_picker_callback: pickImage,
            convert_urls: false,
            entity_encoding: "raw",
            allow_html_in_named_anchor: true, // Markers wrap the words they jump to.
            extended_valid_elements: "math[*]", // Equations. Their contents are still sanitized.
            setup: function(editor) {
                editor.ui.registry.addIcon("sigma", '<svg width="24" height="24"><path d="M6 4h12v4h-2V6H9.6l4.6 6-4.6 6H16v-2h2v4H6v-1.6L11.2 12 6 5.6z"/></svg>');
                editor.ui.registry.addIcon("flag", '<svg width="24" height="24"><path d="M6 3h2v1h10l-2.5 4L18 12H8v9H6z"/></svg>');
                editor.ui.registry.addToggleButton("equation", {
                    icon: "sigma",
                    tooltip: "Equation",
                    onAction: function() { openEquationDialog(editor); },
                    onSetup: function(api) {
                        return editor.selection.selectorChangedWithUnbind("span.equation", api.setActive).unbind;
                    }
                });
                editor.ui.registry.addToggleButton("marker", {
                    icon: "flag",
                    tooltip: "Marker (jump here while prompting)",
                    onAction: function() { openMarkerDialog(editor); },
                    onSetup: function(api) {
                        return editor.selection.selectorChangedWithUnbind("a.marker", api.setActive).unbind;
                    }
                });
                editor.ui.registry.addMenuButton("lettercase", {
                    icon: "change-case",
                    tooltip: "Change case",
                    fetch: function(callback) {
                        callback([
                            { type: "menuitem", text: "UPPERCASE", onAction: function() { changeCase(editor, function(t) { return t.toUpperCase(); }); } },
                            { type: "menuitem", text: "lowercase", onAction: function() { changeCase(editor, function(t) { return t.toLowerCase(); }); } }
                        ]);
                    }
                });
                editor.ui.registry.addButton("scriptspacing", {
                    icon: "line-height",
                    tooltip: "Line and break spacing",
                    onAction: options.openSpacing
                });
                editor.ui.registry.addButton("scriptfullscreen", {
                    icon: "fullscreen",
                    tooltip: "Fullscreen (F11)",
                    onAction: options.toggleFullscreen
                });
                // An element that only holds an equation isn't empty, so don't let it be cleaned up.
                editor.on("PreInit", function() {
                    editor.schema.getNonEmptyElements().math = {};
                });
                editor.on("dblclick", function(event) {
                    if (!editor.mode.isReadOnly() && editor.dom.getParent(event.target, "span.equation"))
                        openEquationDialog(editor);
                });
                editor.on("SetContent", function(event) {
                    if (!event.paste)
                        return;
                    var bookmark = editor.selection.getBookmark();
                    splitBreaks(editor.getBody());
                    editor.selection.moveToBookmark(bookmark);
                });
                // It would scroll the page, but it's the box around the script that scrolls.
                editor.on("ScrollIntoView", function(event) {
                    event.preventDefault();
                    showInEditor(editor, event.elm);
                });
                editor.on("focus", function() { options.onFocus(true); });
                editor.on("blur", function() { options.onFocus(false); });
                editor.on("keydown", function(event) {
                    // Returning false would cancel the key.
                    options.onKeyDown(event);
                });
                editor.on("input change undo redo", options.onChange);
            }
        }).then(function(editors) {
            if (!editors.length)
                throw new Error("The text editor could not start.");
            var editor = editors[0];
            return {
                getContent: function() {
                    return editor.getContent();
                },
                // Replaces the whole document. Undo never reaches back into another script.
                setContent: function(html, readOnly) {
                    editor.mode.set("design");
                    var spacing = /line-height:\s*([\d.]+)\s*(?:em)?\s*[;"']/i.exec(html);
                    if (spacing)
                        options.onLineSpacing(spacing[1]);
                    editor.setContent(cleanLegacyHTML(html));
                    splitBreaks(editor.getBody());
                    editor.undoManager.clear();
                    editor.undoManager.add();
                    editor.mode.set(readOnly ? "readonly" : "design");
                },
                showCursor: function() {
                    editor.selection.scrollIntoView();
                },
                getStart: function() {
                    return getStart(editor.getBody());
                },
                countWords: function() {
                    return editor.plugins.wordcount.body.getWordCount();
                },
                focus: function() {
                    editor.focus();
                }
            };
        });
    }

    return {
        create: create,
        escapeHTML: escapeHTML,
        renderEquation: renderEquation
    };
}());
