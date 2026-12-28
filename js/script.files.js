/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors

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

// Copies of the scripts outside of the browser, so that clearing its data doesn't lose them.
// Where the browser allows it, every script is kept as a file in a folder the user picks.
// Elsewhere, the user has to download them, and this keeps track of which ones were.
var scriptFiles = (function() {
    'use strict';

    var COPIES_KEY = "IFTeleprompterCopies",
        MODE_KEY = "IFTeleprompterCopyMode",
        FOLDER_KEY = "IFTeleprompterFolder",
        DATABASE = "IFTeleprompterFiles",
        STORE = "handles";

    var supported = typeof window.showDirectoryPicker === "function",
        folder = null,          // { id, handle }
        connected = false,      // Whether we may write to the folder.
        copies = {},            // Last known copy of each script, by its id.
        running = null,
        again = false;

    /* The folder is remembered in a database, since localStorage only takes text. */

    function database(mode, action) {
        return new Promise(function(resolve, reject) {
            var opening = indexedDB.open(DATABASE, 1);
            opening.onupgradeneeded = function() {
                opening.result.createObjectStore(STORE);
            };
            opening.onerror = function() {
                reject(opening.error);
            };
            opening.onsuccess = function() {
                var transaction = opening.result.transaction(STORE, mode),
                    request = action(transaction.objectStore(STORE));
                transaction.oncomplete = function() {
                    opening.result.close();
                    resolve(request.result);
                };
                transaction.onabort = function() {
                    opening.result.close();
                    reject(transaction.error);
                };
            };
        });
    }

    function readCopies() {
        copies = dataManager.getJSON(COPIES_KEY) || copies;
        return copies;
    }

    function setCopy(id, copy) {
        readCopies()[id] = copy;
        try {
            dataManager.setItem(COPIES_KEY, JSON.stringify(copies));
        } catch (err) {
            console.error(err); // Still known until the page is closed.
        }
    }

    function usesDownloads() {
        return !supported || dataManager.getItem(MODE_KEY) === "download";
    }

    // Resolves once it's known whether the folder of the last visit can be used.
    async function load() {
        folder = null;
        connected = false;
        if (!supported)
            return;
        try {
            folder = await database("readonly", function(store) {
                return store.get("folder");
            }) || null;
            connected = !!folder && await folder.handle.queryPermission({ mode: "readwrite" }) === "granted";
        } catch (err) {
            console.error(err);
        }
    }

    // Both of these need a click, and resolve to false if the user backs out.
    async function reconnect() {
        connected = await folder.handle.requestPermission({ mode: "readwrite" }) === "granted";
        return connected;
    }

    async function choose() {
        var handle;
        try {
            handle = await window.showDirectoryPicker({ id: "scripts", mode: "readwrite", startIn: "documents" });
        } catch (err) {
            if (err.name === "AbortError")
                return false;
            throw err;
        }
        if (!folder || !await folder.handle.isSameEntry(handle))
            folder = { id: Date.now().toString(36), handle: handle };
        connected = true;
        try {
            await database("readwrite", function(store) {
                return store.put(folder, "folder");
            });
            dataManager.removeItem(MODE_KEY);
            dataManager.setItem(FOLDER_KEY, folder.id); // Tells other tabs.
        } catch (err) {
            console.error(err); // It works, but has to be chosen again next time.
        }
        return true;
    }

    function useDownloads() {
        dataManager.setItem(MODE_KEY, "download");
    }

    /* Files */

    function toHTML(name, data) {
        return '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>' + scriptEditor.escapeHTML(name) +
            "</title>\n</head>\n<body>\n" + data + "\n</body>\n</html>\n";
    }

    // A name that every system accepts, without the extension.
    function fileName(name) {
        var letters = Array.from(name.replace(/[\\\/:*?"<>|~\x00-\x1f\x7f]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "")),
            encoder = new TextEncoder();
        while (encoder.encode(letters.join("")).length > 200)
            letters.pop();
        name = letters.join("").trim() || "Untitled";
        return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? "_" + name : name;
    }

    // The file if it exists, or null.
    async function find(name) {
        try {
            return await (await folder.handle.getFileHandle(name)).getFile();
        } catch (err) {
            if (err.name === "NotFoundError")
                return null;
            throw err;
        }
    }

    function belongsToAnother(file, id) {
        return scriptStore.list().some(function(script) {
            var other = script.id;
            return other !== id && copies[other] && copies[other].folder === folder.id && copies[other].file === file;
        });
    }

    async function writeCopy(script) {
        var old = readCopies()[script.id],
            base = fileName(script.name),
            html = toHTML(script.name, script.data || ""),
            owned = false,
            target = null,
            file;

        // Only ever overwrite files written from here, and not if something else changed them since.
        if (old && old.folder === folder.id && old.file) {
            file = await find(old.file);
            owned = !!file && file.lastModified === old.disk;
            if (old.base === base && (owned || !file))
                target = old.file;
        }
        file = null;
        for (var n = 1; !target; n++) {
            var name = base + (n > 1 ? " (" + n + ")" : "") + ".html";
            try {
                file = await find(name);
            } catch (err) {
                if (err.name === "TypeMismatchError") // There's a folder with that name.
                    continue;
                throw err;
            }
            // The same script, for example after importing it back from this folder.
            if (!file || !belongsToAnother(name, script.id) && await file.text() === html)
                target = name;
        }
        if (!file) {
            var handle = await folder.handle.getFileHandle(target, { create: true }),
                writable = await handle.createWritable();
            await writable.write(html);
            await writable.close();
            file = await handle.getFile();
        }
        setCopy(script.id, {
            folder: folder.id,
            file: target,
            base: base,
            name: script.name,
            modified: script.modified || 0,
            disk: file.lastModified
        });
        // It was renamed.
        if (owned && old.file !== target)
            await folder.handle.removeEntry(old.file).catch(function() {});
    }

    async function writeAll() {
        var problem = null,
            scripts = scriptStore.list();
        for (var i = 0; i < scripts.length; i++) {
            readCopies();
            if (hasCopy(scripts[i]))
                continue;
            try {
                await writeCopy(scripts[i]);
            } catch (err) {
                problem = err;
                // The folder is gone, or access was withdrawn.
                if (err.name === "NotFoundError" || err.name === "NotAllowedError" || err.name === "SecurityError") {
                    connected = false;
                    break;
                }
            }
        }
        if (problem)
            throw problem;
    }

    // Writes every script that isn't in the folder yet. Rejects if any of them failed.
    function sync() {
        if (running) {
            again = true;
            return running;
        }
        running = (async function() {
            try {
                // Never finish before "running" is set, or it would stay set.
                await null;
                do {
                    again = false;
                    if (!connected || usesDownloads())
                        return;
                    // One tab at a time.
                    await (navigator.locks ? navigator.locks.request(COPIES_KEY, writeAll) : writeAll());
                } while (again);
            } finally {
                running = null;
            }
        }());
        return running;
    }

    // Whether the latest version of the script, as stored in the browser, has a copy.
    function hasCopy(script) {
        var copy = copies[script.id];
        if (!copy || copy.modified !== (script.modified || 0))
            return false;
        return usesDownloads() || !!folder && copy.folder === folder.id && copy.name === script.name;
    }

    return {
        FOLDER_KEY: FOLDER_KEY,
        supported: supported,
        load: load,
        reconnect: reconnect,
        choose: choose,
        useDownloads: useDownloads,
        usesDownloads: usesDownloads,
        toHTML: toHTML,
        fileName: fileName,
        sync: sync,
        hasCopy: function(script) {
            readCopies();
            return hasCopy(script);
        },
        everCopied: function(script) {
            return !!readCopies()[script.id];
        },
        markDownloaded: function(script) {
            // While a folder is in use, that's where the copy is.
            if (usesDownloads())
                setCopy(script.id, { modified: script.modified || 0 });
        },
        // Whether scripts can be copied without asking the user anything first.
        isReady: function() {
            return usesDownloads() || connected;
        },
        folderName: function() {
            return folder ? folder.handle.name : "";
        },
        // Files stay where they are.
        forget: function() {
            return database("readwrite", function(store) {
                return store.clear();
            }).catch(function() {});
        }
    };
}());
