function parseWish(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const id = typeof body.id === "string" ? body.id.toLowerCase() : "";
  const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
    || !name || Array.from(name).length > 80 || /[\r\n\t]/.test(name)
    || !message || Array.from(message).length > 1000
    || controlCharacters.test(name + message)) return null;
  return { id, name, message };
}

module.exports = { parseWish, maxWishBodyBytes: 8192 };
