// P6-03b: a stand-in BroadcastChannel for Vitest. Messages reach the other channels of the same name, as in a browser.
export function installFakeChannel(vi) {
  const open = new Set();
  class FakeChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      this.sent = [];
      open.add(this);
    }

    postMessage(data) {
      this.sent.push(data);
      const copy = JSON.parse(JSON.stringify(data));
      [...open].filter((c) => c !== this && c.name === this.name).forEach((c) => setTimeout(() => c.onmessage?.({ data: copy }), 0));
    }

    close() {
      open.delete(this);
    }
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return {
    // A window of our own on the channel, like the other screen.
    other(name = 'retail-customer-display') {
      const received = [];
      const channel = new FakeChannel(name);
      channel.onmessage = (event) => received.push(event.data);
      return { channel, received, send: (data) => channel.postMessage(data) };
    },
  };
}
