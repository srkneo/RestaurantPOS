// OFFA7d: photos of dishes and the shop's logo, kept in the phone and in its backup. Same rules and messages as MenuPhotos.cs and
// LogoAndAuditEndpoints.cs. A picture is base64 text in the table picture; id is the dish, 0 is the logo.
import { bad, checkFields, missing } from './refuse.js';
import { insert, one } from './store.js';

const LOGO = 0;
const PHOTO_MOST = 300 * 1024;
const LOGO_MOST = 512 * 1024;
const BAD_PHOTO = 'Use a JPEG, PNG or WebP photo up to 300 KB.';

const sizeOf = (data) => (typeof data === 'string' && data ? (data.length / 4) * 3 - (/=*$/.exec(data)[0].length) : 0);
// What the file really is, not what its name says: an SVG or a page can hold a script.
function typeOf(data) {
  const start = atob(data.slice(0, 16));
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
}

const remove = (db, id) => db.run('DELETE FROM picture WHERE id = ?', [id]);
function put(db, id, data, type, now, credit = null, creditUrl = null) {
  const old = one(db, 'SELECT version FROM picture WHERE id = ?', [id])?.version ?? 0;
  const version = Math.max(now.getTime(), old + 1);
  remove(db, id);
  insert(db, 'picture', { id, type, version, data, credit, credit_url: creditUrl });
  return version;
}
const show = (db, id) => {
  const p = one(db, 'SELECT type, data FROM picture WHERE id = ?', [id]) ?? missing();
  return { image: p.data, type: p.type };
};
const dish = (db, id) => one(db, 'SELECT id FROM item WHERE id = ? AND deleted = 0', [id]) ?? missing();

export function savePhoto(db, id, body, now) {
  dish(db, id);
  const size = sizeOf(body.file);
  const type = size > 0 && size <= PHOTO_MOST ? typeOf(body.file) : null;
  if (!type) bad(BAD_PHOTO);
  return { menuItemId: id, photoVersion: put(db, id, body.file, type, now) };
}
// OFFA20a: a photo of Pixabay that install.js brought from our server, with the name of its maker.
export function savePixabay(db, id, { file, credit, creditUrl }, now) {
  dish(db, id);
  const type = (typeof file === 'string' && file ? typeOf(file) : null) ?? bad('Choose a photo first.');
  return { menuItemId: id, photoVersion: put(db, id, file, type, now, credit, creditUrl), credit, creditUrl };
}
export function removePhoto(db, id) {
  dish(db, id);
  show(db, id);
  remove(db, id);
}
export const photo = (db, id) => { dish(db, id); return show(db, id); };
export const forgetPhoto = remove; // the dish is deleted

export const hasLogo = (db) => one(db, 'SELECT id FROM picture WHERE id = ?', [LOGO]) !== null;
export const logo = (db) => show(db, LOGO);
export const removeLogo = (db) => remove(db, LOGO);
export function saveLogo(db, body, now) {
  const size = sizeOf(body.file);
  if (!(size > 0 && size <= LOGO_MOST)) checkFields({ logo: ['The logo must be an image of up to 512 KB.'] });
  const type = typeOf(body.file) ?? checkFields({ logo: ['Use a PNG, JPG or WebP image.'] });
  put(db, LOGO, body.file, type, now);
}
