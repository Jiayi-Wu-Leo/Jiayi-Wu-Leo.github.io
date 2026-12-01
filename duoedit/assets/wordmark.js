(() => {
  "use strict";

  function create(doc) {
    const wordmark = doc.createElement("span");
    wordmark.className = "duoedit-wordmark";
    [["Duo", "title-duo"], ["Edit", "title-edit"]].forEach(([text, className]) => {
      const part = doc.createElement("span");
      part.className = className;
      part.textContent = text;
      wordmark.append(part);
    });
    return wordmark;
  }

  // Apply branding only to UI labels. Prose, citations and accessible names
  // remain plain text; dynamically changing labels use this same renderer.
  function setText(node, text) {
    const doc = node.ownerDocument;
    node.replaceChildren(...String(text).split(/\b(DuoEdit)\b/g).map((part) =>
      part === "DuoEdit" ? create(doc) : doc.createTextNode(part)));
  }

  window.DuoWordmark = { setText };
})();
