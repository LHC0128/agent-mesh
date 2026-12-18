/**
 * The standalone page bundles its own React (DSH supplies React to the embedded panel). Only the
 * entry touches these modules, and only through the panel's own `ReactModule` shape.
 */
declare module 'react' {
  const React: unknown;
  export default React;
}

declare module 'react-dom/client' {
  export interface Root {
    render(node: unknown): void;
    unmount(): void;
  }
  export function createRoot(container: Element): Root;
}
