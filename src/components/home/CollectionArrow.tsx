export function CollectionArrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={diagonal ? "M5 19 19 5M6 5h13v13" : "M4 12h16m-7-7 7 7-7 7"} />
    </svg>
  );
}
