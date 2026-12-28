/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors
	Modified for CueCue since December 2026: see CHANGELOG.txt

	This file is part of Imaginary Teleprompter, free software under the
	GNU General Public License, version 3 or (at your option) any later version.
	See the LICENSE file for details.
*/

// Reads and writes the scripts kept in this browser. Scripts are always found by
// id, and every write starts from what is stored now, so that a change to one
// script can't bring back an old version of another.
var scriptStore = (function() {
    'use strict';

    var SCRIPTS_KEY = "IFTeleprompterSideBar",
        LAST_KEY = "IFTeleprompterLastScript",
        DOWNLOADS_KEY = "IFTeleprompterDownloads";

    function createID(taken) {
        var id;
        do {
            id = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        } while (taken[id]);
        return id;
    }

    function read() {
        var raw = localStorage.getItem(SCRIPTS_KEY),
            scripts = null,
            taken = {},
            repaired = false;
        if (raw === null)
            return [];
        try {
            scripts = JSON.parse(raw);
        } catch (err) {}
        if (!Array.isArray(scripts)) {
            // Unreadable. Keep a copy instead of overwriting it.
            localStorage.setItem(SCRIPTS_KEY + "Damaged", raw);
            localStorage.removeItem(SCRIPTS_KEY);
            return [];
        }
        // Older versions stored the built-in guide as a script that can't be edited.
        scripts = scripts.filter(function(script) {
            return script && script.editable !== false;
        });
        // They could also store scripts without an id, or with a repeated one.
        scripts.forEach(function(script) {
            if (!script.id || taken[script.id]) {
                script.id = createID(taken);
                repaired = true;
            }
            taken[script.id] = true;
        });
        if (repaired)
            write(scripts);
        return scripts;
    }

    // Throws when the browser refuses to store the data, usually because it's full.
    function write(scripts) {
        localStorage.setItem(SCRIPTS_KEY, JSON.stringify(scripts));
    }

    function get(id) {
        return read().find(function(script) {
            return script.id === id;
        }) || null;
    }

    function create(name, data) {
        var scripts = read(),
            taken = {};
        scripts.forEach(function(script) {
            taken[script.id] = true;
        });
        var script = {
            id: createID(taken),
            name: name,
            data: data,
            editable: true,
            modified: Date.now()
        };
        scripts.push(script);
        write(scripts);
        return script;
    }

    function saveData(id, name, data) {
        var scripts = read(),
            script = scripts.find(function(item) {
                return item.id === id;
            });
        // If it was deleted in another tab while being edited here, put it back.
        if (!script) {
            script = { id: id, name: name, editable: true };
            scripts.push(script);
        }
        script.data = data;
        script.modified = Date.now();
        write(scripts);
        return script;
    }

    function rename(id, name) {
        var scripts = read();
        scripts.forEach(function(script) {
            if (script.id === id)
                script.name = name;
        });
        write(scripts);
    }

    // Which version of each script was last downloaded.
    function getDownloads() {
        return dataManager.getJSON(DOWNLOADS_KEY) || {};
    }

    function isDownloaded(script) {
        return getDownloads()[script.id] === (script.modified || 0);
    }

    function setDownloaded(script) {
        var downloads = getDownloads();
        downloads[script.id] = script.modified || 0;
        try {
            dataManager.setItem(DOWNLOADS_KEY, JSON.stringify(downloads));
        } catch (err) {
            console.error(err); // The reminder to download it will stay.
        }
    }

    function remove(id) {
        write(read().filter(function(script) {
            return script.id !== id;
        }));
    }

    return {
        KEY: SCRIPTS_KEY,
        list: read,
        get: get,
        create: create,
        saveData: saveData,
        rename: rename,
        remove: remove,
        isDownloaded: isDownloaded,
        setDownloaded: setDownloaded,
        // Those that would be lost with the browser's data.
        listNotDownloaded: function() {
            return read().filter(function(script) {
                return script.data && !isDownloaded(script);
            });
        },
        getLast: function() {
            return localStorage.getItem(LAST_KEY);
        },
        setLast: function(id) {
            // Only a convenience, so never let it get in the way.
            try {
                localStorage.setItem(LAST_KEY, id);
            } catch (err) {}
        }
    };
}());

// Script list, script bar, and everything about opening and saving scripts.
var scriptManager = (function() {
    'use strict';

    var AUTOSAVE_DELAY = 800,
        MAX_NAME_LENGTH = 120,
        WORDS_PER_MINUTE = 140, // A common pace for speeches.
        GUIDE = { id: "guide", name: "Instructions", guide: true },
        // What there is before the first script. It's only stored once it's changed.
        DRAFT = { id: "draft", name: "My script", draft: true };

    var editor = null,          // Set once the text editor is ready.
        current = DRAFT,        // The script that is open.
        savedContent = "",      // Editor contents as of the last save or load.
        saveTimer = null,
        saveFailed = false,
        toastTimer = null,
        abandoned = false;      // True after a factory reset: nothing may be saved.

    function $id(id) {
        return document.getElementById(id);
    }

    function formatTime(timestamp) {
        var date = new Date(timestamp),
            time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        if (date.toDateString() === new Date().toDateString())
            return time;
        return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) + ", " + time;
    }

    /* Feedback */

    function setStatus(state, text) {
        $id("scriptStatus").className = "status-" + state;
        $id("scriptStatusText").textContent = text;
    }

    function showSavedStatus() {
        if (current.guide)
            setStatus("guide", "Built-in guide, read only. Create a new script to start writing.");
        else if (current.draft)
            setStatus("guide", "Ready to edit. It saves as you type.");
        // There's nothing to go back to before that.
        $id("showHistory").disabled = !!(current.guide || current.draft);
        if (!current.guide && !current.draft) {
            var time = current.modified ? " at " + formatTime(current.modified) : "";
            if (!current.data)
                setStatus("saved", "Saved in this browser" + time);
            else if (scriptStore.isDownloaded(current))
                setStatus("saved", "Saved in this browser" + time + ", and downloaded");
            else
                setStatus("unsaved", "Saved in this browser only" + time + ". Not downloaded yet.");
        }
    }

    function toast(message) {
        var box = $id("scriptToast");
        box.textContent = message;
        box.classList.add("visible");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function() {
            box.classList.remove("visible");
        }, 3000);
    }

    function describeError(err) {
        if (err && (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED"))
            return "this browser's storage is full. Download this script to keep it, then delete old scripts or large images.";
        return "the browser refused to store it. Download this script to keep it.";
    }

    function updateBar() {
        $id("scriptTitle").textContent = current.name;
        $id("saveScript").disabled = !!current.guide;
        $id("downloadScript").disabled = !!current.guide;
        updateWordCount();
    }

    function updateWordCount() {
        var words = editor ? editor.countWords() : 0;
        $id("scriptWords").textContent = words + (words === 1 ? " word" : " words") +
            (words ? " \u00B7 about " + Math.max(1, Math.round(words / WORDS_PER_MINUTE)) + " min" : "");
    }

    /* Saving */

    function hasUnsavedChanges() {
        return !!editor && !current.guide && !abandoned && editor.getContent() !== savedContent;
    }

    // Saves the open script if needed. Returns false if its changes could not be stored.
    function save(evenUnchanged) {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (!editor || current.guide || abandoned)
            return true;
        var content = editor.getContent();
        if (content !== savedContent || evenUnchanged === true && current.draft) {
            var previous = current;
            try {
                current = scriptStore.saveData(current.id, current.name, content);
            } catch (err) {
                saveFailed = true;
                setStatus("error", "Not saved: " + describeError(err));
                return false;
            }
            savedContent = content;
            remember(previous);
            renderList();
            updateWordCount();
        }
        saveFailed = false;
        showSavedStatus();
        return true;
    }

    // Adds what was just saved to the history of the open script.
    function remember(previous, reason) {
        return versionStore.record(current.id, { data: current.data, modified: current.modified || Date.now() },
            previous, reason).catch(console.warn);
    }

    function saveNow() {
        if (current.guide)
            openNameDialog("new");
        else if (save(true)) {
            remember(null, "saved");
            toast("\u201C" + current.name + "\u201D saved in this browser");
        }
    }

    function onEditorChange() {
        if (!editor || current.guide || abandoned)
            return;
        // The editor also reports changes when nothing did, such as after saving.
        if (saveTimer === null && !hasUnsavedChanges())
            return;
        // While saving fails, leave the explanation on screen.
        if (!saveFailed)
            setStatus("unsaved", "Unsaved changes\u2026");
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function() {
            save();
            updateWordCount();
        }, AUTOSAVE_DELAY);
    }

    // To be called before the open script is replaced by another one.
    function canLeaveCurrent() {
        return save() || window.confirm("\u201C" + current.name + "\u201D has changes that could not be saved. Open another script and lose them?");
    }

    /* Opening */

    function show(script) {
        clearTimeout(saveTimer);
        saveTimer = null;
        saveFailed = false;
        current = script;
        editor.setContent(script.guide || script.draft ? $id(script.guide ? "guideContent" : "draftContent").innerHTML : script.data || "", !!script.guide);
        savedContent = editor.getContent();
        scriptStore.setLast(script.id);
        updateBar();
        showSavedStatus();
        renderList();
    }

    function open(id) {
        if (!editor)
            return;
        if (id !== current.id) {
            if (!canLeaveCurrent())
                return;
            show(id === GUIDE.id ? GUIDE : scriptStore.get(id) || DRAFT);
            $id("promptcontainer").scrollTop = 0;
            toast("Opened \u201C" + current.name + "\u201D");
        }
        closeList();
    }

    function createScript(name, data) {
        try {
            return scriptStore.create(name, data);
        } catch (err) {
            window.alert("\u201C" + name + "\u201D could not be created: " + describeError(err));
            return null;
        }
    }

    /* Import and download */

    // A name that every system accepts, without the extension.
    function fileName(name) {
        var letters = Array.from(name.replace(/[\\\/:*?"<>|\x00-\x1f\x7f]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "")),
            encoder = new TextEncoder();
        while (encoder.encode(letters.join("")).length > 200)
            letters.pop();
        return letters.join("").trim() || "Untitled";
    }

    function download(id) {
        if (id === current.id)
            save();
        // Use what's on screen for the open script, even if it could not be saved.
        var isCurrent = id === current.id,
            script = isCurrent ? current : scriptStore.get(id);
        if (!script || script.guide || !editor)
            return;
        var html = '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>' + scriptEditor.escapeHTML(script.name) +
                "</title>\n</head>\n<body>\n" + (isCurrent ? editor.getContent() : script.data) + "\n</body>\n</html>\n",
            link = document.createElement("a"),
            url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
        link.href = url;
        link.download = fileName(script.name) + ".html";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function() {
            URL.revokeObjectURL(url);
        }, 10000);
        // If saving failed, the file has more than what's stored.
        if (!isCurrent || !hasUnsavedChanges())
            scriptStore.setDownloaded(script);
        if (isCurrent && !saveFailed && !hasUnsavedChanges())
            showSavedStatus();
        renderList();
        toast("Downloaded \u201C" + script.name + "\u201D");
    }

    function textToHTML(text) {
        return text.split(/\r\n|\r|\n/).map(function(line) {
            return "<p>" + (scriptEditor.escapeHTML(line) || "<br>") + "</p>";
        }).join("\n");
    }

    // The converter is large, so it's only loaded when it's needed.
    function loadWordConverter() {
        return new Promise(function(resolve, reject) {
            if (window.mammoth) {
                resolve();
                return;
            }
            var script = document.createElement("script");
            script.src = "mammoth/mammoth.browser.min.js";
            script.onload = resolve;
            script.onerror = function() {
                script.remove();
                reject(new Error("The Word converter could not be loaded."));
            };
            document.head.appendChild(script);
        });
    }

    async function wordToHTML(file) {
        await loadWordConverter();
        var result = await window.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
                styleMap: ["u => u"],
                ignoreEmptyParagraphs: false,
                // They're removed below, so don't spend time reading them.
                convertImage: window.mammoth.images.imgElement(async function() {
                    return { src: "" };
                })
            }),
            body = new DOMParser().parseFromString(result.value, "text/html").body;
        // Word adds bookmarks of its own, and here those would become markers.
        body.querySelectorAll("a:not([href])").forEach(function(bookmark) {
            bookmark.replaceWith.apply(bookmark, Array.from(bookmark.childNodes));
        });
        // Images aren't read out, and large ones don't fit in the browser's storage.
        body.querySelectorAll("img").forEach(function(image) {
            var paragraph = image.closest("p");
            image.remove();
            if (paragraph && !paragraph.textContent.trim() && !paragraph.querySelector("img"))
                paragraph.remove();
        });
        // Everything in the prompter's text size, so headings only stay bold.
        body.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach(function(heading) {
            var paragraph = document.createElement("p"),
                bold = document.createElement("strong");
            bold.append.apply(bold, Array.from(heading.childNodes));
            if (bold.textContent.trim())
                paragraph.appendChild(bold);
            heading.replaceWith(paragraph);
        });
        // At most one empty line in a row, and none at the start or the end.
        Array.from(body.children).forEach(function(paragraph) {
            if (paragraph.tagName !== "P" || paragraph.textContent.trim())
                return;
            var next = paragraph.nextElementSibling;
            if (!paragraph.previousElementSibling || !next || next.tagName === "P" && !next.textContent.trim())
                paragraph.remove();
            else
                paragraph.replaceChildren(document.createElement("br"));
        });
        return body.innerHTML.trim();
    }

    function readFile(file) {
        return new Promise(function(resolve, reject) {
            var reader = new FileReader();
            reader.onload = function() {
                resolve(reader.result);
            };
            reader.onerror = reject;
            reader.readAsText(file);
        });
    }

    function importFiles(files) {
        var failed = [],
            imported = [];
        if (files.length)
            toast("Importing\u2026");
        files.reduce(function(previous, file) {
            return previous.then(function() {
                var isHTML = /\.html?$/i.test(file.name) || file.type === "text/html",
                    isText = /\.(txt|text)$/i.test(file.name) || file.type === "text/plain",
                    isWord = /\.docx$/i.test(file.name);
                if (!isHTML && !isText && !isWord) {
                    failed.push(file.name);
                    return;
                }
                return (isWord ? wordToHTML(file) : readFile(file)).then(function(text) {
                    var name = file.name.replace(/\.(html?|txt|text|docx)$/i, "").slice(0, MAX_NAME_LENGTH) || "Untitled",
                        data = isWord ? text : isHTML ? new DOMParser().parseFromString(text, "text/html").body.innerHTML.trim() : textToHTML(text),
                        script = createScript(name, data);
                    if (script)
                        imported.push(script);
                }, function(err) {
                    console.warn(err);
                    failed.push(file.name);
                });
            });
        }, Promise.resolve()).then(function() {
            renderList();
            if (imported.length) {
                open(imported[imported.length - 1].id);
                toast(imported.length === 1 ? "Imported \u201C" + imported[0].name + "\u201D" : "Imported " + imported.length + " scripts");
            }
            if (failed.length)
                window.alert("These files could not be imported: " + failed.join(", ") + ".\nOnly Word (.docx), .txt and .html files without a password are supported. Save older Word documents (.doc) as .docx first.");
        });
    }

    // Files can be dropped anywhere on the page.
    function initDrop() {
        var timer;

        function hide() {
            clearTimeout(timer);
            $id("dropHint").hidden = true;
        }

        // Pictures go into the script, so those are for the text editor.
        function isForUs(event) {
            var items = Array.from(event.dataTransfer ? event.dataTransfer.items : []).filter(function(item) {
                return item.kind === "file";
            });
            return items.length ? !items.every(function(item) {
                return item.type.startsWith("image/");
            }) : !!event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files");
        }

        function canImport() {
            return editor && !document.querySelector("dialog[open], .tox-dialog, #framecontainer.open");
        }

        function onDrag(event) {
            if (!isForUs(event))
                return;
            // Otherwise the browser would leave the page to open the file.
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = canImport() ? "copy" : "none";
            $id("dropHint").hidden = !canImport();
            // It repeats while the files are over the page, and not all browsers tell when they leave.
            clearTimeout(timer);
            timer = setTimeout(hide, 600);
        }

        window.addEventListener("dragenter", onDrag, true);
        window.addEventListener("dragover", onDrag, true);
        window.addEventListener("drop", function(event) {
            hide();
            if (!isForUs(event))
                return;
            event.preventDefault();
            event.stopPropagation();
            if (canImport())
                importFiles(Array.from(event.dataTransfer.files));
        }, true);
    }

    /* Dialogs */

    function openNameDialog(purpose, script) {
        var dialog = $id("nameDialog"),
            input = $id("scriptName");
        if (!editor || dialog.open)
            return;
        $id("nameDialogTitle").textContent = purpose === "new" ? "New script" : "Rename script";
        $id("nameDialogConfirm").textContent = purpose === "new" ? "Create" : "Rename";
        input.value = script ? script.name : "";
        input.maxLength = MAX_NAME_LENGTH;
        $id("nameDialogForm").onsubmit = function() {
            var name = input.value.trim();
            if (!name) {
                input.value = "";
                input.reportValidity();
                return false;
            }
            dialog.close();
            if (purpose === "new") {
                if (!canLeaveCurrent())
                    return false;
                var created = createScript(name, "");
                if (created) {
                    show(created);
                    closeList();
                    toast("Created \u201C" + name + "\u201D. It saves as you type.");
                    // Asks the browser not to clear the scripts when the disk is full.
                    if (navigator.storage && navigator.storage.persist)
                        navigator.storage.persist().catch(function() {});
                    editor.focus();
                }
            } else {
                try {
                    // The draft has to be stored to keep its name.
                    if (script.draft) {
                        current = scriptStore.saveData(script.id, name, editor.getContent());
                        savedContent = current.data;
                        showSavedStatus();
                    } else
                        scriptStore.rename(script.id, name);
                } catch (err) {
                    window.alert("The script could not be renamed: " + describeError(err));
                    return false;
                }
                if (script.id === current.id) {
                    current.name = name;
                    updateBar();
                }
                renderList();
                toast("Renamed to \u201C" + name + "\u201D");
            }
            return false;
        };
        dialog.showModal();
        input.focus();
        input.select();
    }

    function openDeleteDialog(script) {
        var dialog = $id("deleteDialog");
        $id("deleteDialogName").textContent = script.name;
        $id("deleteDialogConfirm").onclick = function() {
            dialog.close();
            var scripts = scriptStore.list(),
                index = scripts.findIndex(function(item) {
                    return item.id === script.id;
                }),
                neighbour = scripts[index + 1] || scripts[index - 1] || DRAFT;
            try {
                scriptStore.remove(script.id);
            } catch (err) {
                window.alert("The script could not be deleted.");
                return;
            }
            versionStore.remove(script.id).catch(console.warn);
            if (script.id === current.id)
                show(neighbour);
            else
                renderList();
            toast("Deleted \u201C" + script.name + "\u201D");
        };
        dialog.showModal();
    }

    /* Version history */

    function describeVersion(version, isCurrent) {
        var words = new DOMParser().parseFromString(version.data.replace(/<\/(p|li|h\d|div|td)>|<br>/g, " $&"), "text/html")
                .body.textContent.split(/\s+/).filter(Boolean).length;
        return [isCurrent ? "Current version" : version.reason === "saved" ? "Saved by you" : version.reason === "restored" ? "Restored" : "",
            words + (words === 1 ? " word" : " words")].filter(Boolean).join(" \u00B7 ");
    }

    // In a frame that can't run anything, since it's shown as it was stored.
    function previewVersion(version) {
        var colors = getComputedStyle($id("historyDialog"));
        $id("historyPreview").srcdoc = "<!DOCTYPE html><meta charset=utf-8><style>body{margin:16px;font:16px/1.5 system-ui,sans-serif;" +
            "overflow-wrap:break-word;color:" + colors.color + ";background:" + colors.backgroundColor + "}p{margin:0 0 .4em}img{max-width:100%}</style>" +
            version.data;
    }

    function openHistory() {
        var dialog = $id("historyDialog"),
            list = $id("historyList"),
            id = current.id;
        if (!editor || current.guide || current.draft || dialog.open || !save())
            return;
        // Scripts from before there was a history start it here.
        remember(null).then(function() {
            return versionStore.list(id);
        }).then(function(versions) {
            if (id !== current.id || document.querySelector("dialog[open]"))
                return;
            var selected = null;

            function select(version, button) {
                selected = version;
                list.querySelectorAll("[aria-current]").forEach(function(other) {
                    other.removeAttribute("aria-current");
                });
                button.setAttribute("aria-current", "true");
                $id("historyRestore").disabled = version.data === current.data;
                previewVersion(version);
            }

            $id("historyName").textContent = current.name;
            list.textContent = "";
            versions.forEach(function(version, index) {
                var item = document.createElement("li"),
                    button = document.createElement("button"),
                    time = document.createElement("span"),
                    detail = document.createElement("span");
                button.type = "button";
                button.className = "script-open";
                time.className = "script-name";
                time.textContent = formatTime(version.time);
                detail.className = "script-detail";
                detail.textContent = describeVersion(version, index === 0 && version.data === current.data);
                button.append(time, detail);
                button.onclick = function() {
                    select(version, button);
                };
                item.appendChild(button);
                list.appendChild(item);
                if (index === 0)
                    select(version, button);
            });
            $id("historyEmpty").hidden = versions.length > 1;
            $id("historyRestore").onclick = function() {
                restoreVersion(selected);
            };
            $id("historyCopy").onclick = function() {
                var name = (current.name.slice(0, MAX_NAME_LENGTH - 30) + " (" + formatTime(selected.time) + ")"),
                    copy = createScript(name, selected.data);
                if (!copy)
                    return;
                dialog.close();
                open(copy.id);
            };
            dialog.showModal();
            list.scrollTop = 0;
        }).catch(function(err) {
            console.warn(err);
            window.alert("This browser doesn't let the site keep a version history. Private windows often don't. Your scripts are still saved as usual.");
        });
    }

    function restoreVersion(version) {
        var previous;
        // Another tab may have changed it meanwhile.
        previous = scriptStore.get(current.id) || current;
        try {
            current = scriptStore.saveData(current.id, current.name, version.data);
        } catch (err) {
            window.alert("The version could not be restored: " + describeError(err));
            return;
        }
        remember(previous, "restored");
        $id("historyDialog").close();
        show(current);
        $id("promptcontainer").scrollTop = 0;
        toast("Restored the version of " + formatTime(version.time));
    }

    // Closing the tab keeps the scripts, but they'd go with the browser's data. Browsers
    // only show a text of their own when closing, so explain it to those who stay.
    function openReminder() {
        var dialog = $id("reminderDialog"),
            scripts = scriptStore.listNotDownloaded(),
            list = $id("reminderList");
        if (!scripts.length || document.querySelector("dialog[open]"))
            return;
        list.textContent = "";
        scripts.forEach(function(script) {
            var item = document.createElement("li");
            item.textContent = script.name;
            list.appendChild(item);
        });
        $id("reminderDownload").textContent = scripts.length === 1 ? "Download it" : "Download all " + scripts.length;
        $id("reminderDownload").onclick = function() {
            dialog.close();
            // Browsers drop downloads that start at the same time.
            scripts.forEach(function(script, index) {
                setTimeout(download, index * 400, script.id);
            });
        };
        dialog.showModal();
    }

    /* Script list */

    function iconButton(icon, label, action) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "icon-button";
        button.title = label;
        button.setAttribute("aria-label", label);
        button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-' + icon + '"/></svg>';
        button.onclick = action;
        return button;
    }

    function listItem(script) {
        var li = document.createElement("li"),
            openButton = document.createElement("button"),
            name = document.createElement("span"),
            detail = document.createElement("span"),
            isCurrent = script.id === current.id;
        openButton.type = "button";
        openButton.className = "script-open";
        name.className = "script-name";
        name.textContent = script.name;
        detail.className = "script-detail";
        detail.textContent = (isCurrent ? "Open now" : "") + (isCurrent && (script.guide || script.draft || script.modified) ? " \u00B7 " : "") +
            (script.guide ? "Built-in guide" : script.draft ? "Not changed yet" : script.modified ? "Saved " + formatTime(script.modified) : "") +
            (!script.guide && script.data && !scriptStore.isDownloaded(script) ? " \u00B7 Not downloaded" : "");
        openButton.appendChild(name);
        openButton.appendChild(detail);
        openButton.onclick = function() {
            open(script.id);
        };
        li.appendChild(openButton);
        if (isCurrent) {
            li.className = "current";
            openButton.setAttribute("aria-current", "true");
        }
        if (!script.guide) {
            li.appendChild(iconButton("pencil", "Rename " + script.name, function() {
                openNameDialog("rename", script);
            }));
        }
        if (!script.guide && !script.draft) {
            li.appendChild(iconButton("download", "Download " + script.name, function() {
                download(script.id);
            }));
            li.appendChild(iconButton("trash", "Delete " + script.name, function() {
                openDeleteDialog(script);
            }));
        }
        return li;
    }

    function renderList() {
        var list = $id("scriptList"),
            scripts = scriptStore.list();
        list.textContent = "";
        (scripts.length ? scripts : [DRAFT]).concat(GUIDE).forEach(function(script) {
            list.appendChild(listItem(script));
        });
    }

    function isListOpen() {
        return $id("scriptPanel").classList.contains("open");
    }

    function openList() {
        renderList();
        $id("scriptPanel").classList.add("open");
        $id("toggleScripts").setAttribute("aria-expanded", "true");
        $id("closeScripts").focus();
    }

    function closeList() {
        $id("scriptPanel").classList.remove("open");
        $id("toggleScripts").setAttribute("aria-expanded", "false");
    }

    /* Set-up */

    // Another tab of this site changed the stored scripts.
    function onStorage(event) {
        if (event.key !== scriptStore.KEY || !editor || abandoned)
            return;
        var stored = scriptStore.get(current.id);
        if (stored && !hasUnsavedChanges() && stored.data !== current.data) {
            show(stored);
            toast("\u201C" + current.name + "\u201D was updated from another tab");
        } else {
            if (stored && stored.name !== current.name) {
                current.name = stored.name;
                updateBar();
            }
            renderList();
        }
    }

    function init() {
        $id("toggleScripts").onclick = function() {
            if (isListOpen())
                closeList();
            else
                openList();
        };
        $id("closeScripts").onclick = function() {
            closeList();
            $id("toggleScripts").focus();
        };
        $id("newScript").onclick = $id("newScriptFromList").onclick = function() {
            openNameDialog("new");
        };
        $id("importScripts").onclick = function() {
            if (editor)
                $id("importInput").click();
        };
        $id("importInput").onchange = function() {
            var files = Array.from(this.files);
            this.value = ""; // Allows importing the same file again.
            importFiles(files);
        };
        initDrop();
        $id("saveScript").onclick = saveNow;
        $id("showHistory").onclick = openHistory;
        $id("downloadScript").onclick = function() {
            download(current.id);
        };
        document.querySelectorAll("dialog [data-close]").forEach(function(button) {
            button.onclick = function() {
                button.closest("dialog").close();
            };
        });

        // Ctrl+S or Cmd+S, wherever the focus is.
        document.addEventListener("keydown", function(event) {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
                event.preventDefault();
                event.stopPropagation();
                saveNow();
            }
        }, true);

        // A click outside the list closes it.
        document.addEventListener("pointerdown", function(event) {
            if (isListOpen() && !event.target.closest("#scriptPanel, #toggleScripts, dialog"))
                closeList();
        });

        window.addEventListener("storage", onStorage);
        // Phones may close a page in the background without any other warning.
        document.addEventListener("visibilitychange", function() {
            if (document.visibilityState === "hidden")
                save();
        });
        window.addEventListener("pagehide", save);
        window.addEventListener("beforeunload", function(event) {
            var saved = save();
            if (abandoned || saved && !scriptStore.listNotDownloaded().length)
                return;
            event.preventDefault();
            event.returnValue = "";
            // Only gets to run if the user stays.
            setTimeout(openReminder, 300);
        });
        renderList();
    }

    // Called when the text editor is ready: go back to the last open script.
    function start(readyEditor) {
        editor = readyEditor;
        var scripts = scriptStore.list(),
            // Always one that can be edited, even if the guide was the last one open.
            script = scriptStore.get(scriptStore.getLast()) || scripts[scripts.length - 1];
        show(script || DRAFT);
        if (script)
            toast("Reopened \u201C" + script.name + "\u201D");
    }

    return {
        init: init,
        start: start,
        save: save,
        saveNow: saveNow,
        onEditorChange: onEditorChange,
        closeList: closeList,
        openGuide: function() {
            open(GUIDE.id);
        },
        getContent: function() {
            return editor ? editor.getContent() : "";
        },
        showCursor: function() {
            if (editor)
                editor.showCursor();
        },
        getStart: function() {
            return editor ? editor.getStart() : 0;
        },
        isReady: function() {
            return !!editor;
        },
        fail: function() {
            setStatus("error", "The text editor could not start. Your saved scripts are safe; try reloading the page.");
        },
        abandon: function() {
            abandoned = true;
        }
    };
}());
