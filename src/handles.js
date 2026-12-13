/**
 * Maps long Graph message ids to short handles ("m1", "m2", ...) so small
 * models never have to copy 150-character ids. Lives for one server process.
 */
export class HandleRegistry {
  #byHandle = new Map();
  #byId = new Map();
  #next = 1;

  handleFor(id) {
    let handle = this.#byId.get(id);
    if (!handle) {
      handle = `m${this.#next++}`;
      this.#byId.set(id, handle);
      this.#byHandle.set(handle, id);
    }
    return handle;
  }

  idFor(handle) {
    const id = this.#byHandle.get(handle.trim().toLowerCase());
    if (!id) throw new Error(`Unknown id ${handle}. Call list_emails first and use its ids (m1, m2, ...).`);
    return id;
  }

  /** Points an existing handle to a new Graph id (ids change after a move). */
  update(handle, newId) {
    const oldId = this.#byHandle.get(handle);
    this.#byId.delete(oldId);
    this.#byId.set(newId, handle);
    this.#byHandle.set(handle, newId);
  }
}
