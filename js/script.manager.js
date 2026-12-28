/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors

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
        LAST_KEY = "IFTeleprompterLastScript";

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
        GUIDE = { id: "guide", name: "Instructions", guide: true };

    var editor = null,          // Set once the text editor is ready.
        current = GUIDE,        // The script that is open.
        savedContent = "",      // Editor contents as of the last save or load.
        saveTimer = null,
        saveFailed = false,
        toastTimer = null,
        copyProblem = "",       // Why the last copy to the folder failed.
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
        else if (scriptFiles.hasCopy(current))
            setStatus("saved", (scriptFiles.usesDownloads() ? "Saved and downloaded" : "Saved in \u201C" + scriptFiles.folderName() + "\u201D") +
                (current.modified ? " at " + formatTime(current.modified) : ""));
        else if (scriptFiles.usesDownloads())
            setStatus("unsaved", "Only in this browser. Click Save to download a copy.");
        else if (!scriptFiles.isReady())
            setStatus("error", "Only in this browser, the folder isn't available. Click Save to fix it.");
        else if (copyProblem)
            setStatus("error", copyProblem);
        else
            setStatus("unsaved", "Copying to \u201C" + scriptFiles.folderName() + "\u201D\u2026");
    }

    function showCopyInfo() {
        $id("copyInfo").textContent = scriptFiles.usesDownloads() ?
            "Kept in this browser, plus the copies you download." :
            scriptFiles.folderName() ? "Kept in this browser and in your folder \u201C" + scriptFiles.folderName() + "\u201D." :
            "Choose a folder to keep your scripts in.";
        $id("changeFolder").hidden = !scriptFiles.supported;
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
        $id("scriptWords").textContent = words + (words === 1 ? " word" : " words");
    }

    /* Saving */

    function hasUnsavedChanges() {
        return !!editor && !current.guide && !abandoned && editor.getContent() !== savedContent;
    }

    // Saves the open script if needed. Returns false if its changes could not be stored.
    function save() {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (!editor || current.guide || abandoned)
            return true;
        var content = editor.getContent();
        if (content !== savedContent) {
            try {
                current = scriptStore.saveData(current.id, current.name, content);
            } catch (err) {
                saveFailed = true;
                setStatus("error", "Not saved: " + describeError(err));
                return false;
            }
            savedContent = content;
            renderList();
        }
        saveFailed = false;
        showSavedStatus();
        if (!scriptFiles.hasCopy(current))
            copyToFolder();
        return true;
    }

    // Brings the folder up to date with every script, not just the open one.
    function copyToFolder() {
        return scriptFiles.sync().then(function() {
            copyProblem = "";
        }, function(err) {
            console.error(err);
            copyProblem = "Saved in this browser, but not in \u201C" + scriptFiles.folderName() + "\u201D. Check that the disk isn't full, then click Save.";
        }).then(function() {
            if (!saveFailed && !hasUnsavedChanges())
                showSavedStatus();
        });
    }

    function saveNow() {
        if (!editor)
            return;
        if (current.guide) {
            newScript();
            return;
        }
        if (!save())
            return;
        requireCopies(function() {
            if (scriptFiles.usesDownloads()) {
                if (scriptFiles.hasCopy(current))
                    toast("You already have the latest version");
                else
                    download(current.id);
                return;
            }
            copyToFolder().then(function() {
                if (scriptFiles.hasCopy(current))
                    toast("\u201C" + current.name + "\u201D saved in \u201C" + scriptFiles.folderName() + "\u201D");
            });
        }, true);
    }

    /* Copies outside of the browser. They aren't optional. */

    // Calls back once there's somewhere to keep copies, asking the user if needed.
    function requireCopies(then, canCancel) {
        if (scriptFiles.isReady())
            then();
        else
            openCopyDialog(then, canCancel);
    }

    function openCopyDialog(then, canCancel) {
        var dialog = $id("copyDialog"),
            name = scriptFiles.folderName(),
            settled = false;
        if (dialog.open)
            return;

        function finish() {
            settled = true;
            dialog.close();
            showCopyInfo();
            if (!current.guide)
                showSavedStatus();
            copyToFolder();
            then();
        }

        // Runs one of the browser's own prompts, and carries on if the user accepts.
        function attempt(action) {
            return function() {
                $id("copyDialogError").textContent = "";
                action().then(function(accepted) {
                    if (accepted)
                        finish();
                    else
                        $id("copyDialogError").textContent = "No folder was connected. If the browser said it contains system files, make a new folder inside it and choose that one.";
                }, function(err) {
                    console.error(err);
                    $id("copyDialogError").textContent = "That folder can't be used. Try another one.";
                });
            };
        }

        var canReconnect = !!name && !scriptFiles.isReady();
        $id("copyDialogTitle").textContent = canReconnect ? "Reconnect your folder" : "Where should your scripts be saved?";
        $id("copyDialogText").textContent = canReconnect ?
            "Your scripts are saved in \u201C" + name + "\u201D. The browser needs your permission to use it again. Choose \u201CAllow on every visit\u201D if it's offered, to not be asked next time." :
            "Every script is saved in a folder on this computer as you type, so you won't lose them if the browser's data is cleared.";
        $id("copyDialogSteps").hidden = canReconnect;
        $id("copyDialogError").textContent = "";
        $id("reconnectFolder").hidden = !canReconnect;
        $id("reconnectFolder").onclick = attempt(scriptFiles.reconnect);
        $id("chooseFolder").textContent = canReconnect ? "Choose another" : "Choose folder";
        $id("chooseFolder").classList.toggle("primary", !canReconnect);
        $id("chooseFolder").onclick = attempt(scriptFiles.choose);
        $id("useDownloads").onclick = function() {
            scriptFiles.useDownloads();
            finish();
        };
        $id("cancelCopyDialog").hidden = !canCancel;
        dialog.onclose = function() {
            // Browsers let a second Esc close any dialog.
            if (!settled && !canCancel)
                dialog.showModal();
        };
        dialog.oncancel = function(event) {
            if (!canCancel)
                event.preventDefault();
        };
        dialog.showModal();
    }

    function needsDownload() {
        return !current.guide && !abandoned && scriptFiles.usesDownloads() && !!current.data && !scriptFiles.hasCopy(current);
    }

    // Without a folder, the open script has to be downloaded before going on.
    function requireDownload(then) {
        var dialog = $id("downloadDialog");
        if (!needsDownload()) {
            then();
            return;
        }
        if (dialog.open)
            return;
        $id("downloadDialogName").textContent = current.name;
        $id("downloadDialogConfirm").onclick = function() {
            dialog.close();
            download(current.id);
            then();
        };
        dialog.showModal();
    }

    function newScript() {
        if (!editor || !canLeaveCurrent())
            return;
        requireCopies(function() {
            requireDownload(function() {
                openNameDialog("new");
            });
        }, true);
    }

    function onEditorChange() {
        if (!editor || current.guide || abandoned)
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
        editor.setContent(script.guide ? $id("guideContent").innerHTML : script.data || "", !!script.guide);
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
            requireDownload(function() {
                show((id !== GUIDE.id && scriptStore.get(id)) || GUIDE);
                $id("promptcontainer").scrollTop = 0;
                toast("Opened \u201C" + current.name + "\u201D");
                closeList();
            });
            return;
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

    function download(id) {
        // Use what's on screen for the open script, even if it could not be saved.
        var isCurrent = id === current.id,
            script = isCurrent ? current : scriptStore.get(id);
        if (!script || script.guide || !editor)
            return;
        var html = scriptFiles.toHTML(script.name, isCurrent ? editor.getContent() : script.data || ""),
            link = document.createElement("a"),
            url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
        link.href = url;
        link.download = scriptFiles.fileName(script.name) + ".html";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function() {
            URL.revokeObjectURL(url);
        }, 10000);
        // What's stored is older than the file if saving failed.
        if (!isCurrent || !hasUnsavedChanges())
            scriptFiles.markDownloaded(script);
        if (isCurrent && !saveFailed && !hasUnsavedChanges())
            showSavedStatus();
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
                ignoreEmptyParagraphs: false
            }),
            body = new DOMParser().parseFromString(result.value, "text/html").body;
        // Word adds bookmarks of its own, and here those would become markers.
        body.querySelectorAll("a:not([href])").forEach(function(bookmark) {
            bookmark.replaceWith.apply(bookmark, Array.from(bookmark.childNodes));
        });
        // Empty lines need something in them to take up space.
        body.querySelectorAll("p").forEach(function(paragraph) {
            if (!paragraph.hasChildNodes())
                paragraph.appendChild(document.createElement("br"));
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

    function importFiles(event) {
        var input = event.target,
            files = Array.from(input.files),
            failed = [],
            imported = [];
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
            input.value = ""; // Allows importing the same file again.
            renderList();
            if (imported.length) {
                copyToFolder();
                open(imported[imported.length - 1].id);
                toast(imported.length === 1 ? "Imported \u201C" + imported[0].name + "\u201D" : "Imported " + imported.length + " scripts");
            }
            if (failed.length)
                window.alert("These files could not be imported: " + failed.join(", ") + ".\nOnly Word (.docx), .txt and .html files without a password are supported. Save older Word documents (.doc) as .docx first.");
        });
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
                    copyToFolder();
                    toast("Created \u201C" + name + "\u201D. It saves as you type.");
                    editor.focus();
                }
            } else {
                try {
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
                copyToFolder();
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
        $id("deleteDialogFiles").hidden = !scriptFiles.everCopied(script);
        $id("deleteDialogConfirm").onclick = function() {
            dialog.close();
            var scripts = scriptStore.list(),
                index = scripts.findIndex(function(item) {
                    return item.id === script.id;
                }),
                neighbour = scripts[index + 1] || scripts[index - 1] || GUIDE;
            try {
                scriptStore.remove(script.id);
            } catch (err) {
                window.alert("The script could not be deleted.");
                return;
            }
            if (script.id === current.id)
                show(neighbour);
            else
                renderList();
            toast("Deleted \u201C" + script.name + "\u201D");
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
        detail.textContent = (isCurrent ? "Open now" : "") + (isCurrent && (script.guide || script.modified) ? " \u00B7 " : "") +
            (script.guide ? "Built-in guide" : script.modified ? "Saved " + formatTime(script.modified) : "");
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
        var list = $id("scriptList");
        list.textContent = "";
        scriptStore.list().concat(GUIDE).forEach(function(script) {
            list.appendChild(listItem(script));
        });
    }

    function isListOpen() {
        return $id("scriptPanel").classList.contains("open");
    }

    function openList() {
        renderList();
        showCopyInfo();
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
        if (event.key === scriptFiles.FOLDER_KEY && editor && !abandoned) {
            scriptFiles.load().then(function() {
                showCopyInfo();
                showSavedStatus();
            });
            return;
        }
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
        $id("newScript").onclick = $id("newScriptFromList").onclick = newScript;
        $id("changeFolder").onclick = function() {
            if (editor)
                openCopyDialog(function() {}, true);
        };
        $id("importScripts").onclick = function() {
            if (!editor)
                return;
            requireCopies(function() {
                $id("importInput").click();
            }, true);
        };
        $id("importInput").onchange = importFiles;
        $id("saveScript").onclick = saveNow;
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
            // Also stay until the last copy is made.
            if (!save() || !current.guide && !abandoned && current.data && !scriptFiles.hasCopy(current)) {
                event.preventDefault();
                event.returnValue = "";
            }
        });
        renderList();
    }

    // Called when the text editor is ready: go back to the last open script.
    async function start(readyEditor) {
        await scriptFiles.load();
        editor = readyEditor;
        var last = scriptStore.getLast(),
            scripts = scriptStore.list(),
            script = scriptStore.get(last);
        // Coming from a version that didn't remember it.
        if (last === null && scripts.length)
            script = scripts[scripts.length - 1];
        show(script || GUIDE);
        if (script)
            toast("Reopened \u201C" + script.name + "\u201D");
        showCopyInfo();
        if (scripts.length)
            requireCopies(copyToFolder, false);
    }

    return {
        init: init,
        start: start,
        save: save,
        saveNow: saveNow,
        onEditorChange: onEditorChange,
        closeList: closeList,
        // Nothing gets prompted that only exists in this browser. Later changes can wait.
        beforePrompting: function(then) {
            save();
            if (current.guide || scriptFiles.everCopied(current))
                then();
            else
                requireDownload(then);
        },
        openGuide: function() {
            open(GUIDE.id);
        },
        getContent: function() {
            return editor ? editor.getContent() : "";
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
