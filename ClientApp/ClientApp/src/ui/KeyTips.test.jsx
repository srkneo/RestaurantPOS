// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import KeyTips from './KeyTips';
import { giveCodes } from './tipKeys';

const codes = (list) => giveCodes(list.map(([label, row = null]) => ({ label, row })));

describe('KEY5 the letters', () => {
  it('a button gets the first free letter of its name', () => {
    expect(codes([['Save'], ['Search'], ['Sales'], ['ઉમેરો']])).toEqual(['S', 'E', 'A', 'B']);
  });

  it('buttons of a list have the number of their row, the same letter in every row', () => {
    expect(codes([['Add'], ['Edit', 1], ['Delete', 1], ['Edit', 2], ['Delete', 2]])).toEqual(['A', '1E', '1D', '2E', '2D']);
  });

  it('never the same key twice, and none is the start of another, also with 200 buttons', () => {
    const many = codes([...Array.from({ length: 60 }, (_, n) => [`Item ${n}`]), ...Array.from({ length: 140 }, (_, n) => ['Edit', Math.floor(n / 4) + 1])]);
    expect(many.every(Boolean)).toBe(true);
    expect(new Set(many).size).toBe(200);
    expect(many.every((code) => /^([A-Z]|\d[A-Z])$/.test(code))).toBe(true);
  });

  it('negative: more buttons than keys leaves the last ones without one', () => {
    const all = codes(Array.from({ length: 300 }, () => ['x']));
    expect(all.filter(Boolean)).toHaveLength(286);
  });
});

describe('KEY5 Alt on a page', () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function box() {
      const off = this.dataset?.off === 'yes';
      return { left: off ? 5000 : 10, top: 10, right: off ? 5100 : 110, bottom: 50, width: 100, height: 40 };
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const tapAlt = () => {
    fireEvent.keyDown(document.body, { key: 'Alt', code: 'AltLeft' });
    fireEvent.keyUp(document.body, { key: 'Alt', code: 'AltLeft' });
  };
  const tips = () => [...document.querySelectorAll('.key-tip')].map((tip) => tip.textContent);

  it('shows the letters, the letter presses the button, and the page does not see the key', () => {
    const save = vi.fn();
    const page = vi.fn();
    window.addEventListener('keydown', page);
    render(<main><button onClick={save}>Save</button><button disabled>Off</button><button data-off="yes">Far</button><KeyTips /></main>);
    tapAlt();
    expect(tips()).toEqual(['S']);
    page.mockClear();
    fireEvent.keyDown(document.body, { key: 'સ', code: 'KeyS' });
    expect(save).toHaveBeenCalledTimes(1);
    expect(page).not.toHaveBeenCalled();
    expect(tips()).toEqual([]);
    window.removeEventListener('keydown', page);
  });

  it('a row number, then its letter; a box gets the cursor instead of a click', () => {
    const edit = vi.fn();
    render(<main><input aria-label="Name" /><table><tbody><tr><td><button onClick={() => edit(1)}>Edit</button></td></tr><tr><td><button onClick={() => edit(2)}>Edit</button></td></tr></tbody></table><KeyTips /></main>);
    tapAlt();
    expect(tips()).toEqual(['N', '1E', '2E']);
    fireEvent.keyDown(document.body, { key: '2', code: 'Digit2' });
    expect(tips()).toEqual(['2E']);
    fireEvent.keyDown(document.body, { key: 'e', code: 'KeyE' });
    expect(edit).toHaveBeenCalledWith(2);
    tapAlt();
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    expect(screen.getByLabelText('Name')).toHaveFocus();
  });

  it('only the open window has letters', () => {
    render(<div><button>Under</button><div role="dialog" aria-modal="true"><button>Close</button></div><KeyTips /></div>);
    tapAlt();
    expect(tips()).toEqual(['C']);
  });

  it('negative: Alt with another key, a long Alt and Alt+Tab show nothing; another key or Escape puts the letters away', () => {
    vi.useFakeTimers();
    render(<main><button>Save</button><KeyTips /></main>);
    fireEvent.keyDown(document.body, { key: 'Alt', code: 'AltLeft' });
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN', altKey: true });
    fireEvent.keyUp(document.body, { key: 'Alt', code: 'AltLeft' });
    expect(tips()).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'Alt', code: 'AltLeft' });
    vi.advanceTimersByTime(900);
    fireEvent.keyUp(document.body, { key: 'Alt', code: 'AltLeft' });
    expect(tips()).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'Alt', code: 'AltLeft' });
    fireEvent.blur(window);
    fireEvent.keyUp(document.body, { key: 'Alt', code: 'AltLeft' });
    expect(tips()).toEqual([]);
    vi.useRealTimers();
    for (const key of ['Escape', 'q']) {
      tapAlt();
      expect(tips()).toEqual(['S']);
      fireEvent.keyDown(document.body, { key });
      expect(tips()).toEqual([]);
    }
  });

  it('the Alt button on top does the same', () => {
    render(<main><button>Save</button><KeyTips /></main>);
    fireEvent(window, new Event('pos-key-tips'));
    expect(tips()).toEqual(['S']);
    tapAlt();
    expect(tips()).toEqual([]);
  });
});
