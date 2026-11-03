interface Window {
  jipsa: any;
  jipsaBuildId: string;
}
interface Element {
  dataset: DOMStringMap;
  style: CSSStyleDeclaration;
  onclick: ((event: MouseEvent) => any) | null;
  focus(): void;
  disabled: boolean;
  open: boolean;
}
interface EventTarget {
  value: any;
  tagName: string;
  validity: ValidityState;
  setCustomValidity(message: string): void;
  closest(selectors: string): any;
}
declare const Terminal: any;
declare const FitAddon: any;
declare const UnicodeGraphemesAddon: any;
declare const SearchAddon: any;
declare const mermaid: any;
