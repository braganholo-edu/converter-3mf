(() => {
  let t = null;
  try { t = localStorage.getItem("c3mf.tema"); } catch {}
  document.documentElement.dataset.tema = t ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
})();
