(function (global) {
  global.WebiliaUI = global.WebiliaUI || {};
  if (global.WebiliaUI.header) return;
var __wuiModule = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // assets/js/header.js
  var header_exports = {};
  __export(header_exports, {
    init: () => init
  });
  function positionMenu(group) {
    const menu = group.querySelector(".wui-header__group-links");
    menu.style.removeProperty("--wui-header-menu-offset");
    const style = getComputedStyle(menu);
    if (style.position !== "absolute") return;
    const nav = group.parentElement.getBoundingClientRect();
    const bounds = menu.getBoundingClientRect();
    const left = Math.max(nav.left, Math.min(bounds.left, nav.right - bounds.width));
    const offset = (left - bounds.left) * (style.direction === "rtl" ? -1 : 1);
    if (offset) menu.style.setProperty("--wui-header-menu-offset", `${offset}px`);
  }
  function init(root) {
    const openGroups = "[data-wui-header-group][open]";
    root.addEventListener("toggle", (event) => {
      if (event.target.matches(openGroups)) positionMenu(event.target);
    }, true);
    (root.ownerDocument || root).defaultView.addEventListener("resize", () => {
      for (const group of root.querySelectorAll(openGroups)) positionMenu(group);
    });
    root.addEventListener("click", (event) => {
      for (const group of root.querySelectorAll(openGroups)) {
        if (!group.contains(event.target)) group.open = false;
      }
    });
    root.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const group = event.target.closest(openGroups);
      if (!group) return;
      event.preventDefault();
      group.open = false;
      group.querySelector("summary").focus();
    });
  }
  return __toCommonJS(header_exports);
})();

  global.WebiliaUI.header = __wuiModule;
  __wuiModule.init(document);
})(window);
