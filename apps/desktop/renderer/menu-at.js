let rightButtonDown = false;
addEventListener(
  "pointerdown",
  (e) => (rightButtonDown ||= e.button === 2),
  true,
);
addEventListener(
  "pointerup",
  (e) => e.button === 2 && (rightButtonDown = false),
  true,
);
export function menuAt(menu, event) {
  event.preventDefault();
  const show = () => {
    menu.showPopover();
    menu.querySelector("button")?.focus({ focusVisible: false });
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = Math.min(event.clientX, innerWidth - width) + "px";
    menu.style.top = Math.min(event.clientY, innerHeight - height) + "px";
  };
  if (rightButtonDown) addEventListener("pointerup", show, { once: true });
  else show();
}
