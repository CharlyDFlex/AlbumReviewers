// Every other route — no modal. Same reason as ../page.tsx: on soft
// navigation, an unmatched slot keeps its previous content, so without this
// the modal would stay open after signing in.
export default function CatchAll() {
  return null;
}
