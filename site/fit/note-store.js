export function createNoteStore(projectId, release, {previous = [], valid}) {
  const prefix = projectId + '-fit-notes-v1-';
  const storageKey = prefix + release.id;

  function read(id = release.id) {
    try {
      const items = JSON.parse(localStorage.getItem(prefix + id) || '[]');
      return Array.isArray(items) ? items.filter(valid) : [];
    } catch {
      return [];
    }
  }

  function write(items) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
      return true;
    } catch {
      return false;
    }
  }

  function history() {
    const versions = new Map(previous.filter(version => version.id !== release.id).map(version => [version.id, version.label]));
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix) || key === storageKey) continue;
        const id = key.slice(prefix.length);
        if (/^[0-9a-f]{12}$/.test(id) && !versions.has(id)) versions.set(id, undefined);
      }
    } catch {}
    return [...versions].flatMap(([id, label]) => {
      const items = read(id);
      if (!items.length) return [];
      return [{version: {id, label: label ?? items.find(item => typeof item.version === 'string')?.version ?? id}, items}];
    });
  }

  return {read: () => read(), write, history};
}
