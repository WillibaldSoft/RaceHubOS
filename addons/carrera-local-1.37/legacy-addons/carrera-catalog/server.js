import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const COLLECTIONS = ['digital-124', 'digital-132', 'evolution'];
export function articleNumber(value) {
  const text = String(value ?? '').trim();
  if (/^\d{5}$/.test(text)) return '200' + text;
  return /^200\d{5}$/.test(text) ? text : null;
}
export function trustedImage(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' &&
      u.hostname === 'cdn.shopify.com' &&
      !u.username &&
      !u.password &&
      u.pathname.startsWith('/s/files/1/0944/1037/5507/')
      ? u
      : null;
  } catch {
    return null;
  }
}
const brands = [
  'Mercedes-AMG',
  'Mercedes',
  'Aston Martin',
  'Alfa Romeo',
  'De Tomaso',
  'Red Bull',
  'Volkswagen',
  'Chevrolet',
  'Lamborghini',
  'Porsche',
  'Ferrari',
  'McLaren',
  'Maserati',
  'Pontiac',
  'Plymouth',
  'Ford',
  'Dodge',
  'Shelby',
  'Lancia',
  'Toyota',
  'Nissan',
  'Peugeot',
  'Renault',
  'Opel',
  'BMW',
  'Audi',
  'VW',
  'KTM',
];
export function productEntry(product, collection) {
  const tags = Array.isArray(product?.tags) ? product.tags : [];
  if (!tags.includes('Autos') || tags.includes('Sets') || !COLLECTIONS.includes(collection)) return null;
  const number = articleNumber(product.variants?.[0]?.sku);
  if (!number || typeof product.title !== 'string' || !/^[a-z0-9-]+$/.test(product.handle || '')) return null;
  const series = tags.includes('DIGITAL 124')
    ? 'DIGITAL 124'
    : tags.includes('DIGITAL 132')
      ? 'DIGITAL 132'
      : tags.includes('EVOLUTION')
        ? 'EVOLUTION'
        : null;
  if (!series) return null;
  const title = product.title.trim().slice(0, 240);
  const brand = brands.find((b) => title.toLowerCase().includes(b.toLowerCase())) || 'Carrera';
  const imageUrl = product.images?.map((i) => i.src).find((src) => trustedImage(src)) || null;
  return {
    articleNumber: number,
    brand,
    model: title,
    scale: series === 'DIGITAL 124' ? '1:24' : '1:32',
    series,
    sourceUrl: `https://carrera-toys.com/products/${product.handle}`,
    imageUrl,
    img: null,
  };
}
async function limitedBody(response, limit) {
  if (!response.ok) throw new Error(`Carrera returned HTTP ${response.status}.`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Catalog response exceeds the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export function imageExtension(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
async function imageBytes(url, fetcher) {
  const allowed = trustedImage(url);
  if (!allowed) throw new Error('Invalid image source.');
  const optimized = new URL('https://carrera-toys.com/cdn/shop/' + allowed.pathname.split('/5507/')[1]);
  optimized.search = allowed.search;
  optimized.searchParams.set('width', '240');
  optimized.searchParams.set('format', 'pjpg');
  optimized.searchParams.set('quality', '70');
  allowed.searchParams.set('width', '240');
  allowed.searchParams.set('format', 'pjpg');
  let lastError;
  for (const source of [optimized, allowed]) {
    try {
      const response = await fetcher(source, {
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
        headers: { Accept: 'image/webp,image/jpeg,image/png' },
      });
      const data = await limitedBody(response, 256 * 1024);
      const ext = imageExtension(data);
      if (!ext) throw new Error('Unsupported product image.');
      return { data, ext };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// Read only the manufacturer's explicit spare-parts section, never recommendations.
export function tyreParts(html) {
  const section = html.match(
    /<collapsible-content\b[^>]*\bid="[^"]*ersatzteile[^"]*"[^>]*>([\s\S]*?)<\/collapsible-content>/i
  )?.[1];
  if (section === undefined)
    throw new Error('Cannot identify the official spare-parts section; existing tyre data is preserved.');
  const parts = [];
  for (const anchor of section.matchAll(/<a\b[^>]*href="(\/products\/(200\d{5})-[a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = anchor[3]
      .match(/<div\b[^>]*class="inside-products-inhaltose__title"[^>]*>([\s\S]*?)<\/div>/i)?.[1]
      ?.replace(/<[^>]*>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .trim();
    if (!title || !/reifen|\b(tyres?|tires?)\b/i.test(title)) continue;
    if (parts.some((p) => p.articleNumber === anchor[2])) continue;
    parts.push({
      articleNumber: anchor[2],
      title: title.slice(0, 400),
      sourceUrl: `https://carrera-toys.com${anchor[1]}`,
      axle: /front|vorder/i.test(title) ? 'front' : /rear|hinter/i.test(title) ? 'rear' : null,
    });
  }
  return parts;
}

/** Trusted optional provider. Construction/status/lookup never contact the shop. */
export function createCatalogAddon({ store, uploads, fetcher = fetch }) {
  const controller = new AbortController();
  const job = { running: false, phase: 'idle', processed: 0, total: 0, error: null };
  let completion = null;
  const remote = (url, options = {}) =>
    fetcher(url, {
      ...options,
      signal: AbortSignal.any([controller.signal, options.signal || AbortSignal.timeout(25000)]),
      redirect: 'error',
    });
  async function read() {
    const data = await store.get();
    return {
      version: 1,
      updatedAt: data?.updatedAt || null,
      entries: Array.isArray(data?.entries) ? data.entries.filter((entry) => articleNumber(entry.articleNumber)) : [],
    };
  }
  async function write(data) {
    controller.signal.throwIfAborted();
    await store.set(data);
  }
  async function hasImage(img) {
    if (!/^\/api\/img\/cars\/catalog-200\d{5}-[a-f0-9]{16}\.(jpg|png|webp)$/.test(img || '')) return false;
    return fs.stat(path.join(uploads, 'cars', path.basename(img))).then(
      (file) => file.isFile(),
      () => false
    );
  }
  async function lookup(value) {
    const serial = articleNumber(value);
    if (!serial) throw new Error('Invalid Carrera article number');
    const data = await read();
    const entry = data.entries.find((item) => item.articleNumber === serial);
    if (!entry) return null;
    return { ...entry, serial, img: (await hasImage(entry.img)) ? entry.img : null };
  }
  async function status() {
    const data = await read();
    return { ...job, count: data.entries.length, updatedAt: data.updatedAt };
  }
  async function usedBytes() {
    let bytes = 0;
    for (const type of ['cars', 'drivers', 'tracks', 'teams']) {
      const directory = path.join(uploads, type);
      for (const file of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
        if (file.isFile()) bytes += (await fs.stat(path.join(directory, file.name))).size;
      }
    }
    return bytes;
  }
  async function update() {
    const old = await read();
    const entries = new Map(old.entries.map((entry) => [entry.articleNumber, entry]));
    const found = new Map();
    for (const collection of COLLECTIONS) {
      let complete = false;
      for (let page = 1; page <= 20; page++) {
        controller.signal.throwIfAborted();
        const response = await remote(
          `https://carrera-toys.com/collections/${collection}/products.json?limit=250&page=${page}`,
          { headers: { Accept: 'application/json' } }
        );
        const data = JSON.parse((await limitedBody(response, 8 * 1024 * 1024)).toString());
        if (!Array.isArray(data.products)) throw new Error('Unexpected Carrera product format');
        for (const product of data.products) {
          const entry = productEntry(product, collection);
          if (entry) found.set(entry.articleNumber, entry);
        }
        if (data.products.length < 250) {
          complete = true;
          break;
        }
      }
      if (!complete) throw new Error('Too many catalog pages; existing catalog is preserved');
    }
    if (!found.size) throw new Error('No Carrera cars found; existing catalog is preserved');
    job.phase = 'images';
    job.total = found.size;
    let budget = Math.max(0, Math.min(12 * 1024 * 1024, 28 * 1024 * 1024 - (await usedBytes())));
    await fs.mkdir(path.join(uploads, 'cars'), { recursive: true });
    for (const [serial, entry] of found) {
      controller.signal.throwIfAborted();
      const previous = entries.get(serial);
      if (previous?.imageUrl === entry.imageUrl && (await hasImage(previous.img))) entry.img = previous.img;
      else if (entry.imageUrl && budget > 0) {
        try {
          const { data, ext } = await imageBytes(entry.imageUrl, remote);
          if (data.length <= budget) {
            controller.signal.throwIfAborted();
            const filename = `catalog-${serial}-${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${ext}`;
            await fs.writeFile(path.join(uploads, 'cars', filename), data);
            entry.img = '/api/img/cars/' + filename;
            budget -= data.length;
          }
        } catch {
          /* Keep the previous local image when a preview cannot be fetched. */
        }
      }
      if (!entry.img && (await hasImage(previous?.img))) entry.img = previous.img;
      entries.set(serial, { ...previous, ...entry, ...(previous?.tyres ? { tyres: previous.tyres } : {}) });
      job.processed++;
    }
    await write({
      version: 1,
      updatedAt: new Date().toISOString(),
      entries: [...entries.values()].sort((a, b) => a.articleNumber.localeCompare(b.articleNumber)),
    });
    job.phase = 'done';
  }
  function startUpdate() {
    if (job.running || controller.signal.aborted) return false;
    Object.assign(job, { running: true, phase: 'products', processed: 0, total: 0, error: null });
    completion = update()
      .catch((error) => {
        job.phase = 'error';
        job.error = error.message;
      })
      .finally(() => {
        job.running = false;
      });
    return true;
  }
  async function tyres(value, refresh = false) {
    const entry = await lookup(value);
    if (!entry) throw new Error('Find this car in the cached Carrera catalog first');
    if (!refresh) return entry.tyres || (await store.legacyTyres?.(entry.serial)) || { parts: [] };
    const url = new URL(entry.sourceUrl);
    if (
      url.origin !== 'https://carrera-toys.com' ||
      !/^\/products\/[a-z0-9-]+$/.test(url.pathname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error('Invalid Carrera product source');
    const response = await remote(url);
    const html = (await limitedBody(response, 3 * 1024 * 1024)).toString();
    const result = {
      articleNumber: entry.serial,
      checkedAt: new Date().toISOString(),
      sourceUrl: url.href,
      parts: tyreParts(html),
    };
    const data = await read();
    data.entries = data.entries.map((item) =>
      item.articleNumber === entry.serial ? { ...item, tyres: result } : item
    );
    await write(data);
    return result;
  }
  return {
    status,
    lookup,
    startUpdate,
    tyres,
    get completion() {
      return completion;
    },
    async dispose() {
      controller.abort();
      await completion;
    },
  };
}
