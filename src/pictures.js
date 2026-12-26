'use strict';
// Shrinks the pictures of the stats site and the wiki before the window gets them. A picture
// takes memory for its full size however small it is shown, and with dozens of
// characters, perks and maps on a page that was most of what the app used.
const { nativeImage, net, protocol } = require('electron');

const SCHEME = 'picture';
// By the start of the name in the address.
const SITES = { site: 'https://assets.live.bhvraccount.com', wiki: 'https://deadbydaylight.wiki.gg/images' };
// The most pixels across, by the name in the address. The 2x ones are for
// screens set to more than 100%. ui.css shows none of them larger than this.
const WIDTHS = { 'small-1x': 64, 'small-2x': 128, 'medium-1x': 200, 'medium-2x': 400 };

/** Where a `picture://site-small-1x/path/on/the/site.png` address comes from, and how wide it may be. Null when it isn't one. */
function source(address) {
  const { host, pathname, search } = new URL(address);
  const [, from, size] = host.match(/^(\w+)-(.+)$/) || [];
  if (!Object.hasOwn(SITES, from) || !Object.hasOwn(WIDTHS, size)) return null;
  return { url: SITES[from] + pathname + search, width: WIDTHS[size] };
}

/** `bytes` as a smaller PNG, or as they are when that isn't needed or possible. */
function shrink(bytes, width) {
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty() || image.getSize().width <= width) return bytes;
  return image.resize({ width, quality: 'best' }).toPNG();
}

async function answer(request) {
  const from = source(request.url);
  if (!from) return new Response(null, { status: 404 });
  try {
    const response = await net.fetch(from.url);
    if (!response.ok) return new Response(null, { status: response.status });
    return new Response(shrink(Buffer.from(await response.arrayBuffer()), from.width));
  } catch {
    return new Response(null, { status: 502 }); // Offline. The page leaves the picture out.
  }
}

/** Call before the app is ready. */
const register = () => protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
/** Call once it is. */
const serve = () => protocol.handle(SCHEME, answer);

module.exports = { SITES, register, serve, source };
