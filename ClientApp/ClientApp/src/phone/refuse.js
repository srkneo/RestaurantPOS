// What the engine answers when it says no: the same status and message as the server, so every screen shows the same words.
export class Refusal extends Error {
  constructor(status, body) {
    super(body?.message ?? String(status));
    this.status = status;
    this.body = body;
  }
}
export const bad = (message) => { throw new Refusal(400, { message }); };
export const conflict = (message, more) => { throw new Refusal(409, { message, ...more }); };
export const missing = () => { throw new Refusal(404, null); };
export const checkFields = (errors) => { if (Object.keys(errors).length) throw new Refusal(400, { title: 'One or more validation errors occurred.', status: 400, errors }); };
export const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
