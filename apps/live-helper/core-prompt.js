const input = document.querySelector("input");
window.liveCore.receive((operation) => {
  document.title = operation.title;
  document.querySelector("label").textContent =
    operation.message || operation.title;
  input.value = operation.defaultValue;
  input.focus();
});
document.querySelector("form").addEventListener("submit", (event) => {
  event.preventDefault();
  window.liveCore.submit(input.value);
});
document
  .querySelector("#cancel")
  .addEventListener("click", () => window.liveCore.submit(null));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.liveCore.submit(null);
});
