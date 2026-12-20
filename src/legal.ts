import "@misty-step/manaburn/manaburn.css";
import "./legal.css";

const theme = document.querySelector("select")!;
theme.value = document.documentElement.dataset.mbTheme || "auto";
theme.onchange = () => {
  document.documentElement.dataset.mbTheme = theme.value;
  try {
    localStorage.theme = theme.value;
  } catch {
    // The preference still works for this page without storage.
  }
};
