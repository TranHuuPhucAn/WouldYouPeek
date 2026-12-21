import row from "./CollectionRow.module.css";
import browse from "./LibraryView.module.css";
import styles from "./CollectionLoading.module.css";

export function CollectionLoading({
  kind = "scenario",
  label = `Loading ${kind}s…`,
}: {
  kind?: "scenario" | "playlist";
  label?: string;
}) {
  return (
    <div
      className={`product ${browse.library} ${styles.loading}`}
      role="status"
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={styles.toolbar} />
      <div aria-hidden="true" className={row.collection}>
        <div className={styles.title} />
        <div className={`${row.track} ${styles.track}`} data-kind={kind}>
          {Array.from({ length: kind === "playlist" ? 3 : 5 }, (_, i) => (
            <div key={i} className={styles.card} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function PreviewLoading() {
  return (
    <div className={styles.preview} role="status">
      <span className="sr-only">Loading preview…</span>
      <div aria-hidden="true" className={styles.title} />
      <div aria-hidden="true" className={styles.toolbar} />
      <div aria-hidden="true" className={styles.card} />
    </div>
  );
}
