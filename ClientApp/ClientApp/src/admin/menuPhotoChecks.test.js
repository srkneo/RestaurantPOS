import { describe, it, expect } from 'vitest';
import { checkPhotoFile, checkPhotoSize, pickPhotoFromTransfer, MAX_PHOTO_FILE_BYTES } from './menuPhoto';

// IMG1g: only real picture files, size limits, and no web addresses.
const file = (type, size = 1000, name = 'x') => ({ type, size, name });

describe('checkPhotoFile', () => {
  it('takes JPEG, PNG, WebP and GIF', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp', 'image/gif']) expect(checkPhotoFile(file(t))).toBeNull();
  });
  it('refuses SVG, PDF, HTML, text and missing files', () => {
    for (const t of ['image/svg+xml', 'application/pdf', 'text/html', 'text/plain', '']) expect(checkPhotoFile(file(t))).toBe('onlyImages');
    expect(checkPhotoFile(null)).toBe('onlyImages');
  });
  it('refuses files above 15 MB', () => {
    expect(checkPhotoFile(file('image/png', MAX_PHOTO_FILE_BYTES))).toBeNull();
    expect(checkPhotoFile(file('image/png', MAX_PHOTO_FILE_BYTES + 1))).toBe('tooBig');
  });
});

describe('checkPhotoSize', () => {
  it('takes normal pictures', () => {
    expect(checkPhotoSize(1200, 800)).toBeNull();
    expect(checkPhotoSize(50, 50)).toBeNull();
    expect(checkPhotoSize(8000, 8000)).toBeNull();
  });
  it('refuses huge, tiny or broken sizes', () => {
    expect(checkPhotoSize(8001, 500)).toBe('badSize');
    expect(checkPhotoSize(500, 20000)).toBe('badSize');
    expect(checkPhotoSize(49, 400)).toBe('badSize');
    expect(checkPhotoSize(0, 0)).toBe('badSize');
    expect(checkPhotoSize(undefined, 10)).toBe('badSize');
  });
});

describe('pickPhotoFromTransfer', () => {
  it('takes the first allowed picture file', () => {
    const jpg = file('image/jpeg', 10, 'a.jpg');
    expect(pickPhotoFromTransfer({ files: [file('text/plain'), jpg], types: ['Files'] })).toEqual({ file: jpg });
  });
  it('reads clipboard items when files is empty (copied image)', () => {
    const png = file('image/png', 10, 'image.png');
    const items = [{ kind: 'string', type: 'text/html' }, { kind: 'file', type: 'image/png', getAsFile: () => png }];
    expect(pickPhotoFromTransfer({ files: [], items, types: ['text/html', 'Files'] })).toEqual({ file: png });
  });
  it('refuses other files', () => {
    expect(pickPhotoFromTransfer({ files: [file('application/pdf')], types: ['Files'] })).toEqual({ error: 'onlyImages' });
    expect(pickPhotoFromTransfer({ files: [file('image/svg+xml')], types: ['Files'] })).toEqual({ error: 'onlyImages' });
  });
  it('refuses a web address or HTML without a file', () => {
    expect(pickPhotoFromTransfer({ files: [], items: [], types: ['text/uri-list', 'text/plain'] })).toEqual({ error: 'noLinks' });
    expect(pickPhotoFromTransfer({ files: [], items: [], types: ['text/html'] })).toEqual({ error: 'noLinks' });
  });
  it('leaves plain text alone', () => {
    expect(pickPhotoFromTransfer({ files: [], items: [], types: ['text/plain'] })).toEqual({ error: null });
    expect(pickPhotoFromTransfer(null)).toEqual({ error: null });
  });
});
