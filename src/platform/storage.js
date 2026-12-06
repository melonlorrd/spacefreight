// Browser storage for the save: one JSON document under one key. Storage can be blocked or full, so every access
// is guarded and reports failure instead of throwing.

const KEY = 'spacefreight-save';
/** Keys used under earlier names; read if there is no save under KEY. */
const OLD_KEYS = ['space-freight-save', 'belt-runner-save'];

/** The stored save, parsed, or null if there is none or it cannot be read. */
export function loadSave() {
    try {
        const text = [KEY, ...OLD_KEYS].map((key) => localStorage.getItem(key)).find((t) => t !== null) ?? null;
        return text ? JSON.parse(text) : null;
    } catch (error) {
        console.error('Could not read the save:', error);
        return null;
    }
}

/**
 * Stores a save document. Returns whether it worked.
 * @param {unknown} doc
 */
export function storeSave(doc) {
    try {
        localStorage.setItem(KEY, JSON.stringify(doc));
        return true;
    } catch (error) {
        console.error('Could not write the save:', error);
        return false;
    }
}
