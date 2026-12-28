/*
	CueCue, a modified version of Imaginary Teleprompter
	Copyright (C) 2026 CueCue contributors

	Free software under the GNU General Public License, version 3 or (at your
	option) any later version. See the LICENSE file for details.
*/

// Earlier versions of each script. They're kept in IndexedDB, which has much more room
// than the storage of the scripts, so the history can't stop a script from being saved.
// Nothing here is needed to write: if it fails, there's just no history.
var versionStore = (function() {
    'use strict';

    var DB_NAME = "CueCueVersions",
        STORE = "versions",
        // While typing, a version covers this long. Otherwise there'd be one per second.
        SESSION = 5 * 60 * 1000,
        MAX_VERSIONS = 100,         // Of each script.
        MAX_SIZE = 30e6,            // Of each script, in characters: images are large.
        opening = null,
        queue = Promise.resolve();  // One change at a time, in order.

    function openDB() {
        if (!opening) {
            opening = new Promise(function(resolve, reject) {
                var request = indexedDB.open(DB_NAME, 1);
                request.onupgradeneeded = function() {
                    request.result.createObjectStore(STORE, { keyPath: "key", autoIncrement: true })
                        .createIndex("script", "script");
                };
                request.onsuccess = function() {
                    // Let another tab delete it or upgrade it.
                    request.result.onversionchange = function() {
                        request.result.close();
                        opening = null;
                    };
                    resolve(request.result);
                };
                request.onerror = function() {
                    reject(request.error);
                };
            });
            opening.catch(function() {
                opening = null;
            });
        }
        return opening;
    }

    // Runs work(store, done) in a transaction, and resolves with what done() was given.
    function run(mode, work) {
        var result = queue.then(openDB).then(function(db) {
            return new Promise(function(resolve, reject) {
                var transaction = db.transaction(STORE, mode),
                    value;
                transaction.oncomplete = function() {
                    resolve(value);
                };
                transaction.onabort = transaction.onerror = function() {
                    reject(transaction.error);
                };
                work(transaction.objectStore(STORE), function(answer) {
                    value = answer;
                });
            });
        });
        queue = result.catch(function() {});
        return result;
    }

    function getAll(store, script, callback) {
        store.index("script").getAll(script).onsuccess = function(event) {
            callback(event.target.result);
        };
    }

    // Without tags or the contents of images, to tell how much of the text is left.
    function textLength(html) {
        return html.replace(/<[^>]*>/g, "").length;
    }

    function prune(store, script) {
        getAll(store, script, function(versions) {
            var size = versions.reduce(function(sum, version) {
                    return sum + version.data.length;
                }, 0),
                // The oldest go first, and those saved by hand last. Never the latest.
                order = versions.slice(0, -1).sort(function(a, b) {
                    return !!a.reason - !!b.reason || a.key - b.key;
                }),
                count = versions.length;
            while (order.length && (count > MAX_VERSIONS || size > MAX_SIZE)) {
                var oldest = order.shift();
                store.delete(oldest.key);
                size -= oldest.data.length;
                count--;
            }
        });
    }

    // Remembers what a script has now. "previous" is what it had before this change, and
    // "reason" is why it's worth keeping apart: "saved" or "restored".
    function record(script, now, previous, reason) {
        return run("readwrite", function(store) {
            store.index("script").openCursor(script, "prev").onsuccess = function(event) {
                var cursor = event.target.result,
                    latest = cursor && cursor.value;

                function add(data, time, why) {
                    latest = { script: script, data: data, started: time, time: time, reason: why || null };
                    store.add(latest);
                }

                // Written before there was a history, or just before the page was closed.
                if (previous && previous.data && (!latest || latest.data !== previous.data)) {
                    add(previous.data, previous.modified || now.modified, null);
                    latest.closed = true;
                }
                if (latest && latest.data === now.data) {
                    if (reason && !latest.reason && cursor && latest === cursor.value) {
                        latest.reason = reason;
                        cursor.update(latest);
                    }
                    return;
                }
                if (latest && !latest.reason && !latest.closed && !reason && now.modified - latest.started < SESSION &&
                    // Don't lose what was just deleted.
                    textLength(now.data) >= textLength(latest.data) * 0.7) {
                    latest.data = now.data;
                    latest.time = now.modified;
                    cursor.update(latest);
                    return;
                }
                add(now.data, now.modified, reason);
                prune(store, script);
            };
        });
    }

    return {
        record: record,
        // The latest first.
        list: function(script) {
            return run("readonly", function(store, done) {
                getAll(store, script, function(versions) {
                    done(versions.reverse());
                });
            });
        },
        remove: function(script) {
            return run("readwrite", function(store) {
                store.index("script").openKeyCursor(script).onsuccess = function(event) {
                    var cursor = event.target.result;
                    if (cursor) {
                        store.delete(cursor.primaryKey);
                        cursor.continue();
                    }
                };
            });
        },
        clear: function() {
            return run("readwrite", function(store) {
                store.clear();
            });
        }
    };
}());
