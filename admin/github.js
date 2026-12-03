// Acceso mínimo a la API de GitHub para que el panel lea y publique el catálogo.
// Cada "Publicar" es UN commit con todos los cambios (fotos + catálogo + respaldo).
const API = 'https://api.github.com';

export class GitHub {
  constructor({ owner, repo, branch }, token) {
    this.owner = owner;
    this.repo = repo;
    this.branch = branch;
    this.token = token;
  }

  get base() { return `/repos/${this.owner}/${this.repo}`; }

  async req(method, path, body, accept = 'application/vnd.github+json') {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        cache: 'no-store',
        headers: {
          Accept: accept,
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('Sin conexión con GitHub. Revisa tu internet.');
    }
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).message; } catch {}
      const err = new Error(explain(res.status, msg));
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    return accept.includes('raw') ? res.text() : res.json();
  }

  async verify() {
    const repo = await this.req('GET', this.base);
    if (!repo.permissions?.push) {
      throw new Error('La clave no tiene permiso para escribir en el repositorio (Contents: Read and write).');
    }
    return repo;
  }

  readText(path) {
    return this.req('GET', `${this.base}/contents/${path}?ref=${this.branch}`, null, 'application/vnd.github.raw+json');
  }

  async list(dir) {
    try {
      const items = await this.req('GET', `${this.base}/contents/${dir}?ref=${this.branch}`);
      return Array.isArray(items) ? items : [];
    } catch (e) {
      if (e.status === 404) return [];
      throw e;
    }
  }

  // files: [{ path, text } | { path, blob } | { path, delete: true }]
  async commit(message, files) {
    const ref = await this.req('GET', `${this.base}/git/ref/heads/${this.branch}`);
    const parent = await this.req('GET', `${this.base}/git/commits/${ref.object.sha}`);

    const tree = [];
    for (const f of files) {
      if (f.delete) {
        tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
        continue;
      }
      const content = f.blob ? await blobToBase64(f.blob) : textToBase64(f.text);
      const blob = await this.req('POST', `${this.base}/git/blobs`, { content, encoding: 'base64' });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }

    const newTree = await this.req('POST', `${this.base}/git/trees`, { base_tree: parent.tree.sha, tree });
    const commit = await this.req('POST', `${this.base}/git/commits`, {
      message, tree: newTree.sha, parents: [parent.sha],
    });
    await this.req('PATCH', `${this.base}/git/refs/heads/${this.branch}`, { sha: commit.sha });
    return commit.sha;
  }
}

function explain(status, msg) {
  if (status === 401) return 'La clave no es válida o ya venció.';
  if (status === 403) return 'La clave no tiene los permisos necesarios.';
  if (status === 404) return 'No se encontró el repositorio (¿la clave tiene acceso a "imothis"?).';
  if (status === 409 || status === 422) return `GitHub rechazó el cambio: ${msg || status}. Recarga e intenta de nuevo.`;
  return `GitHub respondió ${status}${msg ? `: ${msg}` : ''}`;
}

function textToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('No se pudo leer la foto'));
    r.readAsDataURL(blob);
  });
}
