// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import TokenDisplay from './TokenDisplay';
import { handlers } from '../test/signalr-mock';

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

function mockAudioAndSpeech({ voices = [{ lang: 'en-IN', name: 'EN' }, { lang: 'hi-IN', name: 'HI' }, { lang: 'gu-IN', name: 'GU' }], holdSpeak = false } = {}) {
  const spoken = [];
  const oscillators = [];
  const pending = [];

  class MockAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = {};
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
  }

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  const synth = {
    getVoices: () => voices,
    speak: vi.fn((u) => {
      spoken.push({ text: u.text, lang: u.lang });
      if (holdSpeak) {
        pending.push(() => u.onend?.());
      } else {
        setTimeout(() => u.onend?.(), 0);
      }
    }),
    cancel: vi.fn(),
  };

  vi.stubGlobal('AudioContext', MockAudioContext);
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  vi.stubGlobal('speechSynthesis', synth);
  return { spoken, oscillators, pending, synth };
}

function mockFetch(orders, settings) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/store/settings') return { ok: true, json: async () => settings };
    if (url === '/api/orders') return { ok: true, json: async () => orders };
    return { ok: false, json: async () => ({}) };
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

describe('Token screen voice and chime (TOK1b)', () => {
  it('announces nothing on first load, hides sound button after tap, speaks twice on Ready and again on calledAt change', async () => {
    const { spoken, oscillators } = mockAudioAndSpeech();
    mockFetch(
      [
        { id: 1, tokenNumber: 10, status: 'Ready', readyAt: new Date().toISOString(), calledAt: null },
        { id: 2, tokenNumber: 12, status: 'Preparing' },
      ],
      { tokenSound: 'voice', tokenVoiceLanguage: 'en' },
    );

    render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(screen.getByText('10')).toBeInTheDocument();
    expect(spoken).toEqual([]);
    expect(oscillators).toHaveLength(0);

    const soundBtn = screen.getByRole('button', { name: 'Tap to turn on sound' });
    fireEvent.click(soundBtn);
    expect(screen.queryByRole('button', { name: 'Tap to turn on sound' })).not.toBeInTheDocument();

    act(() => { handlers.OrderStatusChanged({ orderId: 2, tokenNumber: 12, status: 'Ready', version: 2 }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });

    expect(spoken).toEqual([
      { text: 'Token 12 ready', lang: 'en-IN' },
      { text: 'Token 12 ready', lang: 'en-IN' },
    ]);
    expect(oscillators.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('12').closest('li')).toHaveClass('tokens-flash');

    // Call again via TokenCalled updates calledAt and announces again
    act(() => { handlers.TokenCalled({ orderId: 2, tokenNumber: 12, calledAt: new Date().toISOString() }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(spoken).toHaveLength(4);
  });

  it('uses Hindi and Gujarati texts when configured, and falls back to en-IN or chime only', async () => {
    const hiAudio = mockAudioAndSpeech({ voices: [{ lang: 'hi-IN', name: 'HI' }] });
    mockFetch([], { tokenSound: 'voice', tokenVoiceLanguage: 'hi' });
    const first = render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Tap to turn on sound' }));
    act(() => { handlers.OrderStatusChanged({ orderId: 5, tokenNumber: 7, status: 'Ready' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(hiAudio.spoken[0]).toEqual({ text: 'टोकन 7 तैयार है', lang: 'hi-IN' });
    first.unmount();

    const guAudio = mockAudioAndSpeech({ voices: [{ lang: 'gu-IN', name: 'GU' }] });
    mockFetch([], { tokenSound: 'voice', tokenVoiceLanguage: 'gu' });
    const second = render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Tap to turn on sound' }));
    act(() => { handlers.OrderStatusChanged({ orderId: 6, tokenNumber: 8, status: 'Ready' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(guAudio.spoken[0]).toEqual({ text: 'ટોકન 8 તૈયાર છે', lang: 'gu-IN' });
    second.unmount();

    // Missing gu-IN falls back to en-IN
    const fallbackAudio = mockAudioAndSpeech({ voices: [{ lang: 'en-IN', name: 'EN' }] });
    mockFetch([], { tokenSound: 'voice', tokenVoiceLanguage: 'gu' });
    const third = render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Tap to turn on sound' }));
    act(() => { handlers.OrderStatusChanged({ orderId: 7, tokenNumber: 9, status: 'Ready' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(fallbackAudio.spoken[0]).toEqual({ text: 'Token 9 ready', lang: 'en-IN' });
    third.unmount();

    // No voices available -> chime only, zero speechSynthesis calls
    const chimeOnly = mockAudioAndSpeech({ voices: [] });
    mockFetch([], { tokenSound: 'voice', tokenVoiceLanguage: 'en' });
    render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Tap to turn on sound' }));
    act(() => { handlers.OrderStatusChanged({ orderId: 8, tokenNumber: 15, status: 'Ready' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(chimeOnly.oscillators.length).toBeGreaterThanOrEqual(2);
    expect(chimeOnly.spoken).toEqual([]);
  });

  it('stays silent when Off and plays queued tokens one after another without overlapping', async () => {
    const offAudio = mockAudioAndSpeech();
    mockFetch([], { tokenSound: 'off', tokenVoiceLanguage: 'en' });
    const offView = render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'Tap to turn on sound' })).not.toBeInTheDocument();
    act(() => { handlers.OrderStatusChanged({ orderId: 10, tokenNumber: 20, status: 'Ready' }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(offAudio.oscillators).toHaveLength(0);
    expect(offAudio.spoken).toEqual([]);
    offView.unmount();

    // Overlapping queue check: two tokens arrive at once; second waits for first to complete
    const qAudio = mockAudioAndSpeech({ holdSpeak: true });
    mockFetch([], { tokenSound: 'voice', tokenVoiceLanguage: 'en' });
    render(<I18nProvider><TokenDisplay /></I18nProvider>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Tap to turn on sound' }));

    act(() => {
      handlers.OrderStatusChanged({ orderId: 11, tokenNumber: 21, status: 'Ready' });
      handlers.OrderStatusChanged({ orderId: 12, tokenNumber: 22, status: 'Ready' });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(qAudio.spoken).toEqual([{ text: 'Token 21 ready', lang: 'en-IN' }]);

    // Finish first utterance -> 1s pause -> second utterance of token 21
    await act(async () => { qAudio.pending.shift()(); await vi.advanceTimersByTimeAsync(1000); });
    expect(qAudio.spoken).toEqual([
      { text: 'Token 21 ready', lang: 'en-IN' },
      { text: 'Token 21 ready', lang: 'en-IN' },
    ]);

    // Finish second utterance of token 21 -> now token 22 starts
    await act(async () => { qAudio.pending.shift()(); await vi.advanceTimersByTimeAsync(500); });
    expect(qAudio.spoken.map((s) => s.text)).toEqual([
      'Token 21 ready',
      'Token 21 ready',
      'Token 22 ready',
    ]);
  });
});
