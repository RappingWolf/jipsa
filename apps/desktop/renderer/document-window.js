export const documentWindow = new URLSearchParams(location.search).get(
  "document",
);
if (documentWindow) {
  Storage.prototype.setItem = () => {};
  Storage.prototype.removeItem = () => {};
  document.documentElement.dataset.window = "document";
}
